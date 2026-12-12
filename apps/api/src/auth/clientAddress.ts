import { isIP } from 'node:net';

/**
 * The address a request is counted under; the sign-in limits are per caller.
 *
 * The reverse proxy appends the address it saw as the LAST X-Forwarded-For entry, and the entries
 * before it are whatever the client sent. Behind Cloudflare that last entry is Cloudflare's own
 * edge, so every caller would share one bucket. Cloudflare names the caller in CF-Connecting-IP.
 * That name counts only when the proxy saw a Cloudflare address: a request that reached the proxy
 * another way carries whatever value its sender chose.
 */
const CLOUDFLARE_NETWORKS = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

type ParsedAddress = { value: bigint; bits: 32 | 128 };

/** One address as a number; an IPv4-mapped IPv6 address (the socket form of an IPv4 peer) is its IPv4 value. */
function parseAddress(address: string): ParsedAddress | undefined {
  if (isIP(address) === 4) {
    return { value: address.split('.').reduce((acc, octet) => (acc << 8n) | BigInt(octet), 0n), bits: 32 };
  }
  if (isIP(address) !== 6) return undefined;
  const [head = '', tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined ? left : [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];
  const value = groups.reduce((acc, group) => {
    const hex = group.includes('.')
      ? group.split('.').map((part) => Number(part).toString(16).padStart(2, '0')).join('')
      : group;
    return (acc << 16n) | BigInt(`0x${hex}`);
  }, 0n);
  if (value >> 32n === 0xffffn) return { value: value & 0xffffffffn, bits: 32 };
  return { value, bits: 128 };
}

function inNetwork(address: ParsedAddress, network: string): boolean {
  const [base = '', length = '', extra] = network.split('/');
  const range = parseAddress(base);
  const prefix = Number(length);
  if (!range || extra !== undefined || range.bits !== address.bits || !Number.isInteger(prefix)) return false;
  if (prefix < 0 || prefix > range.bits) return false;
  const shift = BigInt(range.bits - prefix);
  return range.value >> shift === address.value >> shift;
}

export function clientAddress(
  headers: Record<string, string | undefined>,
  socketAddress: string | undefined,
): string {
  const peer = headers['x-forwarded-for']?.split(',').at(-1)?.trim() || socketAddress || 'unknown';
  const parsedPeer = parseAddress(peer);
  const named = headers['cf-connecting-ip']?.trim();
  if (parsedPeer && named && isIP(named) && CLOUDFLARE_NETWORKS.some((network) => inNetwork(parsedPeer, network))) {
    return named;
  }
  return peer;
}
