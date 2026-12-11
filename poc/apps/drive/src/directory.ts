import { Inject, Injectable } from '@nestjs/common';
import { TUNAKO_CONFIG, type TunakoConfig } from '@tunako-poc/server';

export interface DirectoryUser {
  id: string;
  name: string;
  email?: string;
}

/**
 * The user directory, owned by Tunako ID. Drive calls ID's `GET /api/users` with the CALLER's bearer
 * token (the one audience of the POC accepts it) on the INTERNAL ID URL: the origin of the JWKS URL,
 * which is what compose points at the `id` service while `iss` stays the public issuer.
 */
@Injectable()
export class Directory {
  constructor(@Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig) {}

  async list(bearer: string): Promise<DirectoryUser[]> {
    const base = new URL(this.cfg.oidcJwksUrl).origin;
    const res = await fetch(`${base}/api/users`, { headers: { Authorization: bearer } });
    if (!res.ok) throw new Error(`user directory answered ${res.status}`);
    return (await res.json()) as DirectoryUser[];
  }
}
