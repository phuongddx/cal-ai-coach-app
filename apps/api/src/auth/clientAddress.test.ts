import { clientAddress } from './clientAddress';

// 172.64.0.0/13 (172.64.0.0 to 172.71.255.255) and 2606:4700::/32 are Cloudflare networks.
const via = (forwarded: string, cloudflare?: string): Record<string, string | undefined> => ({
  'x-forwarded-for': forwarded,
  ...(cloudflare === undefined ? {} : { 'cf-connecting-ip': cloudflare }),
});

describe('clientAddress', () => {
  it('behind Cloudflare the caller is the address Cloudflare names, so the callers of one edge keep separate limits', () => {
    expect(clientAddress(via('198.51.100.9, 172.64.155.1', '198.51.100.9'), undefined)).toBe('198.51.100.9');
    expect(clientAddress(via('203.0.113.7, 104.16.1.2', '203.0.113.7'), undefined)).toBe('203.0.113.7');
  });

  it('a request the proxy took from any other address keeps the last X-Forwarded-For entry, whatever CF-Connecting-IP says', () => {
    expect(clientAddress(via('198.51.100.9, 203.0.113.50', '9.9.9.9'), undefined)).toBe('203.0.113.50');
  });

  it('a CF-Connecting-IP that is not an address is ignored', () => {
    expect(clientAddress(via('198.51.100.9, 172.64.155.1', 'not an address'), undefined)).toBe('172.64.155.1');
  });

  it('a Cloudflare network ends where its range says: 172.64.0.0/13 stops before 172.72.0.0', () => {
    expect(clientAddress(via('198.51.100.9, 172.71.255.254', '198.51.100.9'), undefined)).toBe('198.51.100.9');
    expect(clientAddress(via('198.51.100.9, 172.72.0.1', '198.51.100.9'), undefined)).toBe('172.72.0.1');
  });

  it('a Cloudflare address written in IPv6 counts too', () => {
    expect(clientAddress(via('2001:db8::7, 2606:4700::6810:1abc', '2001:db8::7'), undefined)).toBe('2001:db8::7');
  });

  it('without X-Forwarded-For the socket address is the caller', () => {
    expect(clientAddress({}, '10.0.0.5')).toBe('10.0.0.5');
    expect(clientAddress({}, undefined)).toBe('unknown');
  });
});
