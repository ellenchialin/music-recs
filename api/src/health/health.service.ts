import { Inject, Injectable, Logger } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { DB, type Db } from "../db/db.module";

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(@Inject(DB) private readonly db: Db) {}

  async isDbUp(): Promise<boolean> {
    try {
      await this.db.execute(sql`select 1`);
      return true;
    } catch (err) {
      // Logged for us, never sent to the caller: driver errors can name users and hosts
      this.logger.warn(`Database check failed: ${(err as Error).message}`);
      return false;
    }
  }
}
