# TroutSense Cloud — administration and package labels

Status: proposed production requirements, not implemented in the demo or deployed cloud.
My Tanks v0.1.46 continues to use the synthetic DEMO-0010 code pool.

## Shipping workflow

1. A staff member signs in to TroutSense Cloud with the Admin group (future
   Shipping group can be granted just label permissions).
2. In Administration > Ownership Codes, choose Generate & Print Label. Generate
   a fresh, unique code on the server and commit the issued record before returning
   the printable label. Generate on demand rather than prepublishing unused codes.
3. The label contains TroutSense Relay, the human-readable eight-character
   ownership code (format 7K9M-2X4R), a QR encoding just that code, and brief
   instructions to enter or scan it during provisioning. Keep it inside the
   packaging or otherwise private until purchase. No MAC is required.
4. Attach the label to the next relay package. The actual relay MAC is established
   at customer provisioning and needs no preassociation or firmware customization.
5. The customer's My Tanks app scans the adjacent relay over Bluetooth, gets its
   stable MAC, accepts the typed or scanned code, and provisions it in their
   account. The server verifies the unused code and performs the account/claim
   transaction described in CLOUD-API.md. The code cannot provision a second MAC.

Print a label from the just-issued response; do not provide a bulk list of
recoverable code secrets. A failed print can retry from that same print view.
If the original code is lost or its confidentiality is uncertain, an authorized
administrator voids it and issues a new label. A claimed code cannot be reset
to unclaimed; transfer/recovery is a separate authenticated operation.

## Code generation and validation

Use the operating system cryptographic random generator and a vowel-free,
human-friendly alphabet: 23456789BCDFGHJKMNPQRSTVWXZ. Exclude A, E, I, O, U
and Y to reduce the chance of accidental offensive words; also exclude visually
ambiguous 0, 1 and L. Apply a server-side prohibited-word filter to the entire
normalized code, including variants with digits interpreted as letters, and
regenerate on a match. Eight uniformly random symbols from this 27-character
alphabet have about 38 bits of entropy (282 billion possibilities before
filtering), versus 32 bits for eight hexadecimal symbols. This is a convenience/entropy tradeoff;
review the size and expected number of simultaneously valid unclaimed codes
before production, and increase length if necessary. Enforce aggressive
server-side throttling of claim attempts, abuse detection and rate limits across
accounts and source addresses, not just by username. Do not log clear codes or
put them in URL query strings.

Generate each code uniquely against a database uniqueness constraint, retrying
on collision. Normalize case and optional display separator consistently. Store
a keyed digest of the normalized code with the server-only secret kept separate
from the database; the label is generated from the clear code only at issuance.
The ownership code is a first-claim secret, NOT an ongoing device credential.
Use authenticated physical relay pairing and the distinct device token for
subsequent reporting.

Suggested OwnershipCodes columns:
- Id (internal identifier).
- CodeDigest (unique).
- ClaimedRelayMac (nullable, unique when non-null).
- IssuedAt, IssuedByUserId.
- ClaimedAt (nullable).
- VoidedAt (nullable).

The code is available when it has neither a claimed MAC nor a void timestamp.
The claim transaction must reject used/void codes, check the relay MAC is not
already claimed, bind the code to the MAC, and link the relay to the authenticated
account. A failed provisioning transaction consumes nothing. Store timestamps and
admin actor IDs for auditing; keep plaintext secrets out of logs.

## Groups and permissions

A user can belong to one or more groups via a many-to-many association.

- Users: UserId, Username, PasswordHash, account metadata.
- Groups: GroupId, Name (unique), description.
- UserGroups: UserId, GroupId (unique pair).

The server assigns the User group to every newly created account, including
accounts created during relay provisioning. Customers cannot assign their own
groups. Admin memberships are assigned through a protected admin workflow;
bootstrap the initial administrator through trusted deployment configuration.
Memberships may be combined (e.g., User + Admin). Use permission checks on the
server, not UI visibility or a client-submitted role. Deny operations when no
membership grants that permission. Keep group administration and customer data
access separate; being Admin does not automatically confer permission to view
another customer's private tank readings.

| Group | Initial permissions |
| --- | --- |
| User (default) | Own account settings, own relays, own readings and alerts, claim an unused valid code |
| Admin | Issue, print, inspect status of and void unclaimed codes; maintain groups and memberships |
| Shipping (optional later) | Generate/print labels and view code status only, no user/group administration |

Expose Administration only to authorized users. Enforce the same permissions on
every admin API request, including label generation and code lookup. Require
strong admin sign-in (including MFA for production), session expiry and audit
records for issuing/voiding codes and membership changes.

Candidate endpoints (not in the executable mock):
- POST /api/v1/admin/ownership-codes — issue code and return one-time label data.
- GET /api/v1/admin/ownership-codes — paginated status/metadata, no clear codes.
- POST /api/v1/admin/ownership-codes/{id}/void — invalidate unused code.
- GET /api/v1/admin/groups — list groups.
- PUT /api/v1/admin/users/{id}/groups — privileged membership management.

Keep the existing public provisioning contract and customer-facing application
unchanged. The demo credentials and codes are never accepted by a production
Cloud server. The actual Cloud database, admin UI, QR printing and group
authorization will be implemented together with the production Cloud service.
