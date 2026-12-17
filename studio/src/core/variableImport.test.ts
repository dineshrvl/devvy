import { describe, expect, it } from 'vitest';
import { mergeVariables, variablesFromFile } from './variableImport';

const CREDS = `# comment
EU-Prod:
  username: eu_reader
  password: s3cret
US-Prod:
  username: CHANGE_ME
  password: CHANGE_ME
client_ssh:
  logins:
    - username: ops
      password: pw1
registry:
  token: tok
`;

describe('variablesFromFile', () => {
  it('flattens a credentials.yaml with a prefix and marks secrets', async () => {
    const { vars, skipped } = await variablesFromFile('credentials.yaml', CREDS, 'billing_');
    expect(vars).toEqual([
      { key: 'billing_eu_prod_username', value: 'eu_reader' },
      { key: 'billing_eu_prod_password', value: 's3cret', secret: true },
      { key: 'billing_client_ssh_logins_1_username', value: 'ops' },
      { key: 'billing_client_ssh_logins_1_password', value: 'pw1', secret: true },
      { key: 'billing_registry_token', value: 'tok', secret: true },
    ]);
    expect(skipped).toBe(2);
  });
  it('reads .env and JSON', async () => {
    expect((await variablesFromFile('.env', 'export API_KEY="a b"\nHOST=h # note\n')).vars)
      .toEqual([{ key: 'api_key', value: 'a b', secret: true }, { key: 'host', value: 'h' }]);
    expect((await variablesFromFile('x.json', '{"db": {"host": "d", "port": 5432}}', 'app_')).vars)
      .toEqual([{ key: 'app_db_host', value: 'd' }, { key: 'app_db_port', value: '5432' }]);
  });
  it('replaces same names when merging', () => {
    expect(mergeVariables([{ key: 'a', value: '1', secret: true }, { key: 'b', value: '2' }], [{ key: 'a', value: '9' }, { key: 'c', value: '3' }]))
      .toEqual([{ key: 'a', value: '9', secret: true }, { key: 'b', value: '2' }, { key: 'c', value: '3' }]);
  });
});
