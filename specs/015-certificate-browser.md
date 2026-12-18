# Feature: Certificate Browser

## Goal

Show every certificate of every Policy Studio project in one read-only view, with its X.509 data and state, and show which projects (policies) hold the same certificate, so a certificate used by several projects can be checked in one place.

## Inputs

- **Projects:** all discovered projects by default (the point is the cross-project view); an **All projects** toggle switches to the projects in scope.
- **Project store (YAML, primary):** `<project>/Environment Configuration/Certificate Store/**/*.yaml` with `type: Certificate`; `_parent.yaml` and other types are skipped. Fields: `dname` (name), `content` (certificate), `key` (optional private key). `content`/`key` are either inline base64 or `{{file "<name>-cert.pem" ["pem"]}}`, resolved next to the YAML file. Files with BEGIN/END lines and bare base64 (converted XML certificates, no `"pem"` option) are both accepted.
- **ENV stage stores:** `../ENV/<stage>/Certificate Store/**/*.yaml` next to the project, same format; labelled with the stage.
- **Legacy XML:** `<entity type="Certificate">` with `dname` and base64 `content`/`key` fvals.
- **References:** any value containing `Certificate Store/<name>` in the project's YAML files (outside the store) and in `../ENV/<stage>/*.yaml`; in XML, `<key type='Certificate'><id field='dname' value='<name>'/>`.
- Command: `policyStudioTools.openCertificateBrowser`; Tools sidebar, Analyze group.

## Behaviour

1. Each certificate entity is decoded with Node's `crypto.X509Certificate`: subject, issuer, CN, serial, validity, SHA-256/SHA-1 fingerprint, public key, SAN, key usage, CA, self-signed.
2. **State:** expired, expiring soon (≤ 30 days), not yet valid, valid, unreadable (missing PEM file, bad data).
3. **Private key:** none, matches the certificate, does not match, or present but unreadable (e.g. encrypted).
4. **Grouping:** copies with the same SHA-256 fingerprint form one entry, across projects and stages. Unreadable copies stay on their own.
5. **Name reuse:** when one name is used for different certificates (different fingerprints), each entry is flagged and links to the others.
6. A reference from a policy counts for the project's copy and every stage copy of that name; a reference in an ENV stage counts for that stage's copy, else the project's copy.

## Outputs

- **List view:** entries grouped by state (expired first), with search (name, subject, issuer, fingerprint, project) and a state filter including **Needs attention** (not valid, name reused, key problem). Details: certificate data, a "Found in" table (project, store, name, private key, reference count, open YAML/PEM/key), the references (click to open), and the PEM with Copy.
- **Matrix view:** certificates × projects; each cell shows where the certificate sits in that project (`store` or stage names), its state colour and key badges. Clicking a row opens it in the list view.

## Not in scope

- Editing, importing or renewing certificates.
- Decrypting keys encrypted with a YAML entity store passphrase.
