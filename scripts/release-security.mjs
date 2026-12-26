const required = [
  "profiles_rls", "profiles_private_boundary", "legacy_profile_access_removed",
  "protected_profile_fields", "protected_provider_fields", "application_rls",
];
export function securityContractIsValid(value) {
  return value?.contract_version === 1 && required.every(name => value[name] === true);
}
