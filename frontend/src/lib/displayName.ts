/**
 * Formats user display name according to design specifications:
 * "profile name if present, else email prefix with digits/symbols stripped,
 * capitalised, max 14 chars, fallback 'there'."
 */
export function formatDisplayName(
  profileName?: string | null,
  email?: string | null
): string {
  if (profileName && profileName.trim()) {
    return profileName.trim().slice(0, 14);
  }

  if (email && email.trim()) {
    const prefix = email.split("@")[0] || "";
    // Strip digits and symbols, keeping only letters
    const lettersOnly = prefix.replace(/[^a-zA-Z]/g, "");
    if (lettersOnly.length > 0) {
      const capitalised =
        lettersOnly.charAt(0).toUpperCase() + lettersOnly.slice(1).toLowerCase();
      return capitalised.slice(0, 14);
    }
  }

  return "there";
}
