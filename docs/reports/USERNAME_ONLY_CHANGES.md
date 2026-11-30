# Username-only changes

- Login continues to use `login-with-username`; it resolves the profile Username to the existing Supabase Auth user and returns the first-login password-change flag.
- New employee creation requires Username + initial password and creates an Auth user using a private synthetic Auth identifier. No invitation email is sent.
- Admin user editor, user list, employee roster and activity messages no longer display or request email fields.
- Username changes update `profiles.username` and the matching `employee_directory.username`; uniqueness is checked across both tables and enforced by the existing unique indexes.
- Existing Auth email identifiers are preserved internally for backward compatibility. Do not delete or bulk-change Auth identifiers for existing accounts.

See `USERNAME_LOGIN_DEPLOY.md` before deploying.
