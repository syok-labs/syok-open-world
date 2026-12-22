export function checkComponents(components, policy) {
  const bad = [];
  for (const c of components) {
    if (!c.licence) bad.push(`${c.name}: no licence stated`);
    else if (!policy.allowed_licences.includes(c.licence)) bad.push(`${c.name}: licence ${c.licence} is not approved`);
  }
  return bad;
}

// Vendored files (third-party code copied into the repo). Each entry:
// { component, version, licence, path, sha256, licenceFile? }. `actual` maps path -> sha256 of the file as it is now.
// Fails when a licence is not approved, a file is missing or changed, or no licence text is shipped next to the code.
export function checkVendored(entries, policy, actual) {
  const bad = [];
  const paths = new Set(entries.map((e) => e.path));
  for (const e of entries) {
    if (!e.licence || !policy.allowed_licences.includes(e.licence)) bad.push(`${e.path}: licence ${e.licence ?? '(none)'} is not approved`);
    if (!e.licenceFile) bad.push(`${e.path}: no licence file named`);
    else if (!paths.has(e.licenceFile)) bad.push(`${e.path}: licence file ${e.licenceFile} is not in the vendored list`);
    if (!actual[e.path]) bad.push(`${e.path}: file missing`);
    else if (actual[e.path] !== e.sha256) bad.push(`${e.path}: content differs from the pinned sha256 (vendored files must stay exact)`);
  }
  return bad;
}
