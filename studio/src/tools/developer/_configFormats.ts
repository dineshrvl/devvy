/** The config formats Config Convert offers; the parsers stay in _config.ts and load on first use. */
export type ConfigFormat = 'json' | 'yaml' | 'toml' | 'ini' | 'env' | 'properties';
export const CONFIG_FORMATS: { value: ConfigFormat; label: string; language: string; ext: string }[] = [
  { value: 'json', label: 'JSON', language: 'json', ext: 'json' },
  { value: 'yaml', label: 'YAML', language: 'yaml', ext: 'yaml' },
  { value: 'toml', label: 'TOML', language: 'ini', ext: 'toml' },
  { value: 'ini', label: 'INI', language: 'ini', ext: 'ini' },
  { value: 'env', label: '.env', language: 'shell', ext: 'env' },
  { value: 'properties', label: '.properties', language: 'ini', ext: 'properties' },
];
