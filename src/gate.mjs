export function checkComponents(components, policy) {
  const bad = [];
  for (const c of components) {
    if (!c.licence) bad.push(`${c.name}: no licence stated`);
    else if (!policy.allowed_licences.includes(c.licence)) bad.push(`${c.name}: licence ${c.licence} is not approved`);
  }
  return bad;
}
