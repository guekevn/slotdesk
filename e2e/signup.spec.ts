import { expect, test, type Locator, type Page } from "@playwright/test";
import { hasSupabase } from "./support/supabase";

// The browser stops a signup with an empty or malformed field and shows its own popup;
// the server action checks the same again. None of these submissions reaches Supabase,
// so they create no users.

const submit = (page: Page) => page.getByRole("button", { name: "Create account" }).click();
const signupForm = (page: Page) => page.locator("form").filter({ has: page.locator('input[name="full_name"]') });
const formError = (page: Page) => signupForm(page).getByRole("alert");
const popup = (input: Locator) => input.evaluate((el: HTMLInputElement) => el.validationMessage);

test.describe("signup form", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/signup");
  });

  test("empty fields: the browser asks for each one, starting with the name", async ({ page }) => {
    await submit(page);
    await expect(page).toHaveURL(/\/signup$/);
    expect(await popup(page.getByLabel("Your name"))).toBe("Please fill out this field.");
    expect(await popup(page.getByLabel("Email"))).toBe("Please fill out this field.");
    expect(await popup(page.getByLabel("Password"))).toBe("Please fill out this field.");
    await expect(page.getByLabel("Your name")).toBeFocused();

    await page.getByLabel("Email").fill("someone@example.com");
    await page.getByLabel("Password").fill("long-enough-password");
    await submit(page);
    await expect(page.getByLabel("Your name")).toBeFocused();
    expect(await popup(page.getByLabel("Your name"))).toBe("Please fill out this field.");
  });

  test("a malformed email gets the browser's popup", async ({ page }) => {
    await page.getByLabel("Your name").fill("Nadia");
    await page.getByLabel("Email").fill("not-an-email");
    await page.getByLabel("Password").fill("long-enough-password");
    await submit(page);
    await expect(page.getByLabel("Email")).toBeFocused();
    expect(await popup(page.getByLabel("Email"))).toContain("'@'");
  });

  test("email and password have a length limit", async ({ page }) => {
    await expect(page.getByLabel("Your name")).toHaveAttribute("maxlength", "100");
    await expect(page.getByLabel("Email")).toHaveAttribute("maxlength", "254");
    await expect(page.getByLabel("Password")).toHaveAttribute("maxlength", "72");
    await page.getByLabel("Password").fill("x".repeat(100));
    await expect(page.getByLabel("Password")).toHaveValue("x".repeat(72));
  });

  test("the server checks again when the browser's checks are bypassed", async ({ page }) => {
    await signupForm(page).evaluate((form: HTMLFormElement) => {
      form.noValidate = true;
      form.querySelectorAll("input").forEach((input) => input.removeAttribute("maxlength"));
    });
    await submit(page);
    await expect(formError(page)).toHaveText("Fill in these fields: Your name, Email, Password.");

    await page.getByLabel("Your name").fill("   ");
    await page.getByLabel("Email").fill("someone@example.com");
    await page.getByLabel("Password").fill("long-enough-password");
    await submit(page);
    await expect(formError(page)).toHaveText("Fill in these fields: Your name.");
    await expect(page.getByLabel("Email")).toHaveValue("someone@example.com");

    await page.getByLabel("Your name").fill("Nadia");
    await page.getByLabel("Email").fill(`${"a".repeat(250)}@example.com`);
    await submit(page);
    await expect(formError(page)).toHaveText("Enter a valid email address.");

    await page.getByLabel("Email").fill("nadia@example.com");
    await page.getByLabel("Password").fill("short");
    await submit(page);
    await expect(formError(page)).toHaveText("Enter an email and a password of at least 8 characters.");

    await page.getByLabel("Password").fill("x".repeat(73));
    await submit(page);
    await expect(formError(page)).toHaveText("Use a password of at most 72 characters.");
  });
});

// The server answers with a message key; the form turns it into text on each render,
// so a message on screen changes along with the language.
test.describe("auth errors follow a language switch", () => {
  const switchTo = (page: Page, name: RegExp) =>
    page.locator('form:has(button[name="locale"])').getByRole("button", { name }).click();

  test("login: wrong password", async ({ page }) => {
    test.skip(!hasSupabase, "needs a real Supabase project");
    await page.goto("/login");
    await page.getByLabel("Email").fill("nobody-here@example.com");
    await page.getByLabel("Password").fill("wrong-password-123");
    await page.getByRole("button", { name: "Log in" }).click();
    const error = page.locator("form").filter({ has: page.getByLabel("Email") }).getByRole("alert");
    await expect(error).toHaveText("Wrong email or password.");

    await switchTo(page, /indonesia/i);
    await expect(error).toHaveText("Email atau kata sandi salah.");
    await expect(page.getByLabel("Email")).toHaveValue("nobody-here@example.com");
    await switchTo(page, /english/i);
    await expect(error).toHaveText("Wrong email or password.");
  });

  test("signup: the names of the missing fields are translated too", async ({ page }) => {
    await page.goto("/signup");
    await signupForm(page).evaluate((form: HTMLFormElement) => {
      form.noValidate = true;
    });
    await submit(page);
    await expect(formError(page)).toHaveText("Fill in these fields: Your name, Email, Password.");
    await switchTo(page, /indonesia/i);
    await expect(formError(page)).toHaveText("Isi kolom berikut: Nama kamu, Email, Kata sandi.");
  });
});
