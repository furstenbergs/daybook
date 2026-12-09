import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from 'jose';

// Validates the Cloudflare Access JWT (Cf-Access-Jwt-Assertion). Pure jose,
// so it also runs on Node.

const jwksCache = new Map<string, JWTVerifyGetKey>();

export function normaliseTeamDomain(teamDomain: string): string {
  return teamDomain
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
}

function remoteJwks(teamDomain: string): JWTVerifyGetKey {
  let jwks = jwksCache.get(teamDomain);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    jwksCache.set(teamDomain, jwks);
  }
  return jwks;
}

/** Returns the lower-cased email from a valid Access JWT, or null if invalid. */
export async function verifyAccessJwt(
  token: string,
  opts: { teamDomain: string; aud: string; keys?: JWTVerifyGetKey },
): Promise<string | null> {
  const teamDomain = normaliseTeamDomain(opts.teamDomain);
  try {
    const { payload } = await jwtVerify(token, opts.keys ?? remoteJwks(teamDomain), {
      issuer: `https://${teamDomain}`,
      audience: opts.aud,
      algorithms: ['RS256'],
    });
    return typeof payload.email === 'string' && payload.email.includes('@')
      ? payload.email.toLowerCase()
      : null;
  } catch {
    return null;
  }
}
