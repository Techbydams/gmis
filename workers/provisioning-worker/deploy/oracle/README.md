# Oracle Cloud Always Free (recommended first in the failover list)

Always-on VM, so **no sleep and no cold start**. Terms below were searched on **2026-12-05**; Oracle
changes them quietly, so re-read the official pages before depending on them.

## Terms and caveats (dated 2026-12-05)
- **Shapes:** up to two `VM.Standard.E2.1.Micro` (AMD, 1 GB RAM each) in any tenancy. Ampere A1 Flex:
  Oracle's reference lists 3,000 OCPU-hours and 18,000 GB-hours per month (= 4 OCPU / 24 GB). An InfoQ
  article of July 2026 reports Oracle quietly halved A1 limits (2 OCPU / 12 GB) without announcement; that
  is **unconfirmed by an official page**, so plan on **1 OCPU / 6 GB**, which is plenty for this worker.
  Going over the free A1 allowance can get A1 instances disabled, then deleted after 30 days.
  ([Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm), [InfoQ](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/))
- **Idle reclaim:** Oracle may stop Always Free compute judged idle over 7 days (CPU, network, and for A1 a
  memory-utilization threshold; sources disagree on the numbers: under 20% vs 10%). A worker that only wakes for
  a few jobs **can look idle**. Mitigations: pick the AMD micro only if you accept it, or run a tiny cron
  that burns some CPU/RAM, or upgrade the account to Pay As You Go (stays free within limits, removes the idle
  reclaim risk for Always Free resources as reported by Oracle, *verify*). A stopped instance can be restarted if
  capacity exists. ([community thread](https://community.oracle.com/CustomerConnect/discussion/671904/reclamation-of-idle-compute-instances))
- **Sign-up:** a real credit/debit card is required for identity verification (a temporary authorization hold
  may appear; not charged unless you upgrade). Virtual, single-use and prepaid cards are not accepted.
  ([Oracle Free Tier FAQ](https://www.oracle.com/uk/cloud/free/faq/))
- **Home region:** Always Free compute can only be created in your **home region**, chosen at sign-up and
  not changeable. Capacity is limited: "Out of host capacity" on A1 is common in busy regions (Frankfurt,
  Milan and Sao Paulo reported). If A1 is unavailable use the AMD micro (1 GB is enough: the worker is small,
  add swap). Choose the region nearest your users that has capacity; ask Oracle if unsure.
  ([Free Tier docs](https://docs.oracle.com/iaas/Content/FreeTier/freetier.htm))

## Setup (what you do)
1. Create the account, then a compute instance: Ubuntu 22.04/24.04, shape A1.Flex 1 OCPU/6 GB (or E2.1.Micro),
   public IPv4 assigned, add your SSH public key. Keep the private key safe.
2. **Network ports** (VCN default security list, ingress): allow TCP **22** (restrict to your IP), and for
   Caddy TCP **80** and **443** from 0.0.0.0/0. For the Cloudflare Tunnel option open **no** inbound ports
   beyond SSH. Ubuntu images also ship iptables rules that block 80/443: on the VM run
   `sudo iptables -I INPUT 6 -p tcp --dport 80 -j ACCEPT` and the same for 443, then
   `sudo netfilter-persistent save`. Never open 8787 publicly.
3. On the VM: install Docker (`curl -fsSL https://get.docker.com | sudo sh`, `sudo systemctl enable --now docker`),
   `git clone` the repo to `/opt/gmis` (branch containing this folder).
4. Create `/etc/gmis-worker.env` (`sudo install -m 600 /dev/null /etc/gmis-worker.env`) with the six required
   variables from `../README.md`, plus `WORKER_DOMAIN=worker.yourdomain.com` (Caddy) or
   `CLOUDFLARE_TUNNEL_TOKEN=...` (tunnel). Same `PROVISIONING_WORKER_SIGNING_SECRET` as on every other host.
5. **HTTPS, choose one:**
   - *Caddy:* add a DNS A record `worker.yourdomain.com` -> the VM's public IP, then
     `docker compose -f workers/provisioning-worker/deploy/oracle/docker-compose.yml --env-file /etc/gmis-worker.env --profile caddy up -d --build`
     (Caddy fetches the certificate itself; needs a domain you control).
   - *Cloudflare Tunnel:* in Cloudflare Zero Trust, Networks, Tunnels, create a tunnel, copy its token, add a
     public hostname pointing to `http://worker:8787`, then use `--profile tunnel` instead.
     Free, no open ports, but the domain must be on Cloudflare. Do not use quick tunnels (random URL, test only).
6. Test `curl https://<host>/health`, then register the URL (see `../README.md`).

## Restart behaviour
`restart: unless-stopped` plus an enabled docker service restarts the worker after crashes and VM reboots.
`gmis-worker.service` is an optional systemd wrapper. Update with `git pull` and re-run the compose command.
Not tested on a real Oracle VM (no account here); compose syntax was not run because Docker is not installed.
