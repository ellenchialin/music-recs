import { Controller, Get, HttpStatus, Inject, Res } from "@nestjs/common";
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { openApiSchema } from "../openapi";
import { healthDownSchema, healthOkSchema, type HealthDown, type HealthOk } from "./health.schema";
import { HealthService } from "./health.service";

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(@Inject(HealthService) private readonly health: HealthService) {}

  @Get()
  @ApiOkResponse({ description: "The service and its database answer", schema: openApiSchema(healthOkSchema) })
  @ApiServiceUnavailableResponse({ description: "The database doesn't answer", schema: openApiSchema(healthDownSchema) })
  // passthrough: we set the status ourselves but still return the body for Nest to serialize
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthOk | HealthDown> {
    if (await this.health.isDbUp()) return { status: "ok", db: "up" };
    res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: "error", db: "down" };
  }
}
