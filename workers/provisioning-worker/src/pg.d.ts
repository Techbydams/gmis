declare module "pg" {
  import type { PgClientAdapter, PostgresConnectConfig } from "./types.js";
  export class Client implements PgClientAdapter {
    constructor(config: PostgresConnectConfig);
    connect(): Promise<void>;
    query<Row = Record<string, unknown>>(
      sql: string,
      params?: unknown[],
    ): Promise<{ rows: Row[] }>;
    end(): Promise<void>;
  }
}
