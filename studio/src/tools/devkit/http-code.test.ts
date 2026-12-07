/** The code generators shared by the API Client's Code tab and the Request to Code tool. */
import { describe, expect, it } from 'vitest';
import { CODE_TARGETS, parseCurl, toCsharp, toCurl, toGo, toJava, toPhp, toPython } from './_http';

describe('code generators', () => {
  it('generates code in every language', () => {
    const r = parseCurl(`curl -X POST 'https://api.example.com/v1/users' -H 'Accept: application/json' -H 'Content-Type: application/json' -d '{"name":"Ada \\"L\\""}'`);
    expect(CODE_TARGETS.map((t) => t.id)).toEqual(['curl', 'fetch', 'axios', 'python', 'go', 'java', 'csharp', 'php', 'httpie']);
    for (const t of CODE_TARGETS) expect(t.make(r)).toContain('api.example.com/v1/users');
    const go = toGo(r);
    expect(go).toContain('http.NewRequest("POST", "https://api.example.com/v1/users", strings.NewReader(`{"name":"Ada \\"L\\""}`))');
    expect(go).toContain('req.Header.Set("Accept", "application/json")');
    expect(go.indexOf('"fmt"')).toBeLessThan(go.indexOf('"strings"'));
    expect(toGo({ ...r, insecure: true, followRedirects: false })).toMatch(/"crypto\/tls"[\s\S]*ErrUseLastResponse[\s\S]*InsecureSkipVerify: true/);
    expect(toJava(r)).toContain('.method("POST", HttpRequest.BodyPublishers.ofString("{\\"name\\":\\"Ada \\\\\\"L\\\\\\"\\"}"))');
    expect(toCsharp(r)).toContain('new StringContent("{\\"name\\":\\"Ada \\\\\\"L\\\\\\"\\"}", Encoding.UTF8, "application/json")');
    expect(toCsharp(r)).not.toContain('TryAddWithoutValidation("Content-Type"');
    expect(toPhp(r)).toContain(`CURLOPT_POSTFIELDS => '{"name":"Ada \\\\"L\\\\""}',`);
    const up = parseCurl(`curl https://e.com/up -F 'file=@a.png' -F name=x`);
    expect(toGo(up)).toContain('w.CreateFormFile("file", "a.png")');
    expect(toPhp(up)).toContain(`'file' => new CURLFile('a.png'),`);
    expect(toCsharp(up)).toContain('form.Add(new StringContent("x"), "name");');
    const bin = parseCurl(`curl -X PUT https://e.com/f --data-binary @dump.zip`);
    expect(bin).toMatchObject({ method: 'PUT', bodyFile: 'dump.zip' });
    expect(toCurl(bin, { multiline: false })).toBe(`curl -X PUT 'https://e.com/f' --data-binary '@dump.zip'`);
    expect(toPython(bin)).toContain(`data = open('dump.zip', 'rb')`);
    expect(toJava(bin)).toContain('BodyPublishers.ofFile(Path.of("dump.zip"))');
  });
});
