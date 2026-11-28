import { describe, expect, it } from "vitest";
import { normalizeEmail, normalizeMobile, parseIdentifier } from "@/lib/auth/identifiers";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

describe("mobile normalisation", () => {
  it.each([
    ["0300 1234567", "03001234567"],
    ["0300-1234567", "03001234567"],
    ["+92 300 1234567", "03001234567"],
    ["00923001234567", "03001234567"],
    ["923001234567", "03001234567"],
    ["3001234567", "03001234567"],
  ])("accepts %s", (input, expected) => expect(normalizeMobile(input)).toBe(expected));

  it.each(["", "12345", "0200 1234567", "0300123456", "0300123456789", "abcdefghijk"])("rejects %j", (input) =>
    expect(normalizeMobile(input)).toBeNull(),
  );
});

describe("email and identifier parsing", () => {
  it("lower-cases and trims email", () => expect(normalizeEmail("  Ali@Example.COM ")).toBe("ali@example.com"));
  it("rejects bad email", () => expect(normalizeEmail("not-an-email")).toBeNull());
  it("detects email vs mobile", () => {
    expect(parseIdentifier("a@b.co")).toEqual({ kind: "email", value: "a@b.co" });
    expect(parseIdentifier("0300 1234567")).toEqual({ kind: "mobile", value: "03001234567" });
    expect(parseIdentifier("a@")).toBeNull();
  });
});

describe("password hashing", () => {
  it("uses argon2id and verifies only the right password", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(h, "correct horse battery")).toBe(true);
    expect(await verifyPassword(h, "wrong")).toBe(false);
    expect(await verifyPassword("garbage", "x")).toBe(false);
  });
});
