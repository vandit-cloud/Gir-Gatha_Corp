import { describe, expect, it } from "vitest";
import { verifyGoogleIdTokenClaims } from "./google-claims";

const CLIENT_ID = "test-client.apps.googleusercontent.com";
const NOW = 1_800_000_000_000;
const valid = {
  iss: "https://accounts.google.com",
  aud: CLIENT_ID,
  exp: NOW / 1000 + 300,
  sub: "1234567890",
  email: "New.User@Example.com",
  email_verified: true,
  name: "New User",
};

describe("verifyGoogleIdTokenClaims", () => {
  it("returns a normalised profile for valid claims", () => {
    expect(verifyGoogleIdTokenClaims(valid, CLIENT_ID, NOW)).toEqual({
      email: "new.user@example.com",
      name: "New User",
      sub: "1234567890",
    });
  });

  it("falls back to the email's local part when Google sends no name", () => {
    expect(verifyGoogleIdTokenClaims({ ...valid, name: undefined }, CLIENT_ID, NOW).name).toBe("new.user");
  });

  it.each([
    ["a foreign issuer", { iss: "https://evil.example" }],
    ["a token for another app", { aud: "other-client" }],
    ["an expired token", { exp: NOW / 1000 - 1 }],
    ["an unverified email", { email_verified: false }],
    ["a missing email", { email: undefined }],
    ["a missing subject", { sub: "" }],
  ])("rejects %s", (_label, override) => {
    expect(() => verifyGoogleIdTokenClaims({ ...valid, ...override }, CLIENT_ID, NOW)).toThrow();
  });
});
