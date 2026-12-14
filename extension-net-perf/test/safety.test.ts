/** Who gets asked before a load test: public hosts, above smoke size, not confirmed before. */
import { describe, expect, it } from 'vitest';
import { hostOfAddress, hostOfUrl, hostsNeedingConfirmation, hostsOfScript, hostsOfSpec, isPrivateHost, specNeedsConfirmation } from '../src/core/k6/safety';
import { blankStep, newSpec, type GrpcStep, type HttpStep } from '../src/core/k6/model';
import { presetProfile } from '../src/core/k6/profiles';

describe('safety', () => {
  it('knows this computer and private networks', () => {
    for (const h of ['localhost', 'api.localhost', '127.0.0.1', '127.8.9.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.1.1', '100.64.0.1', '::1', 'fd12:3456::1', 'fe80::1', '::ffff:10.0.0.1', 'printer.local', 'svc.internal', 'box.lan', 'x.home.arpa', 'api.test', 'host.docker.internal'])
      expect(isPrivateHost(h), h).toBe(true);
    for (const h of ['example.com', '8.8.8.8', '172.32.0.1', '100.128.0.1', '2001:db8::1', '::ffff:8.8.8.8', 'localhost.example.com', ''])
      expect(isPrivateHost(h), h).toBe(false);
  });

  it('finds hosts in URLs, gRPC addresses and scripts', () => {
    expect(hostOfUrl('https://API.example.com:8443/x')).toBe('api.example.com');
    expect(hostOfUrl('http://[::1]:8080/')).toBe('::1');
    expect(hostOfUrl('nope')).toBe('');
    expect(hostOfAddress('grpcb.in:9000')).toBe('grpcb.in');
    expect(hostOfAddress('[::1]:50051')).toBe('::1');
    expect(hostOfAddress('dns:///svc.example.com:443')).toBe('svc.example.com');
    const script = `http.get('https://a.example.com/x'); ws.connect("wss://b.example.com/s"); client.connect('grpc.example.com:443', {}); client.connect(\`\${ENV.X}\`)`;
    expect(hostsOfScript(script, { BASE: 'http://127.0.0.1:3000' }).sort()).toEqual(['127.0.0.1', 'a.example.com', 'b.example.com', 'grpc.example.com']);
  });

  it('resolves variables in a test spec', () => {
    const s = newSpec('scenario');
    s.env = [{ name: 'BASE_URL', value: 'https://api.example.com' }];
    const g = blankStep('grpc') as GrpcStep; g.address = '{{GRPC}}';
    const h = blankStep('http') as HttpStep; h.url = '{{BASE_URL}}/a';
    s.steps = [h, g];
    expect(hostsOfSpec(s, { GRPC: 'grpcb.in:9001' })).toEqual(['api.example.com', 'grpcb.in']);
  });

  it('asks only for public, unconfirmed hosts, and only above smoke size', () => {
    const hosts = ['127.0.0.1', 'api.example.com', 'other.example.com'];
    expect(hostsNeedingConfirmation(hosts, true, [])).toEqual([]);
    expect(hostsNeedingConfirmation(hosts, false, [])).toEqual(['api.example.com', 'other.example.com']);
    expect(hostsNeedingConfirmation(hosts, false, ['API.example.com'])).toEqual(['other.example.com']);
    const s = newSpec('http');
    (s.steps[0] as HttpStep).url = 'https://api.example.com/';
    expect(specNeedsConfirmation(s, [])).toEqual([]); // smoke by default
    s.load = presetProfile('stress');
    expect(specNeedsConfirmation(s, [])).toEqual(['api.example.com']);
    (s.steps[0] as HttpStep).url = 'http://localhost:3000/';
    expect(specNeedsConfirmation(s, [])).toEqual([]);
  });
});
