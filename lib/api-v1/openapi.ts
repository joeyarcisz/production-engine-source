/**
 * The OpenAPI 3.1 description of /api/v1 (spec FR-019), built from the
 * registry and the zod schemas the routes themselves validate with, through
 * z.toJSONSchema. Served at /api/v1/openapi.json and rendered on
 * /developers/rest, so neither can drift from the code.
 */
import { z } from "zod";
import { API_V1_ERROR_CODES, API_V1_ERROR_TYPES } from "@/lib/api-v1/errors";
import { V1_ROUTES, offeredScopes, type V1Route } from "@/lib/api-v1/registry";
import { V1_SCOPE_DESCRIPTIONS, type V1Scope } from "@/lib/api-v1/scopes";

type JsonObject = Record<string, unknown>;

/** A zod schema as plain JSON Schema, without the top-level `$schema` key. */
export function jsonSchemaOf(schema: z.ZodType, io: "input" | "output" = "output"): JsonObject {
  const out = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as JsonObject;
  delete out.$schema;
  return out;
}

const errorSchema: JsonObject = {
  title: "error",
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        type: { type: "string", enum: [...API_V1_ERROR_TYPES] },
        code: { type: "string", enum: API_V1_ERROR_CODES.map((entry) => entry.code) },
        message: { type: "string" },
        param: { type: "string", description: "The query parameter, field or scope at fault, when there is one." },
      },
      required: ["type", "code", "message"],
      additionalProperties: false,
    },
    request_id: { type: "string" },
  },
  required: ["error", "request_id"],
  additionalProperties: false,
};

function errorResponse(description: string) {
  return { description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
}

/** Query and path parameters for one route. */
export function parametersOf(route: V1Route): JsonObject[] {
  const pathParams = [...route.path.matchAll(/\{(\w+)\}/g)].map((match) => ({
    name: match[1],
    in: "path",
    required: true,
    schema: { type: "string" },
  }));
  const query = jsonSchemaOf(route.query, "input") as { properties?: Record<string, JsonObject>; required?: string[] };
  const queryParams = Object.entries(query.properties ?? {}).map(([name, schema]) => {
    const { description, ...rest } = schema;
    return {
      name,
      in: "query",
      required: (query.required ?? []).includes(name),
      ...(description ? { description } : {}),
      schema: rest,
    };
  });
  const headerParams =
    route.method === "POST" && !route.public
      ? [
          {
            name: "Idempotency-Key",
            in: "header",
            required: false,
            description:
              "Up to 255 visible ASCII characters. A retry with the same key and body within 24 hours returns the first response instead of writing again.",
            schema: { type: "string", maxLength: 255 },
          },
        ]
      : [];
  return [...pathParams, ...queryParams, ...headerParams];
}

function operationOf(route: V1Route): JsonObject {
  const scopes = route.scopes as V1Scope[];
  const auth = route.public
    ? "No token needed."
    : route.anyScope
      ? "Needs a token holding at least one scope."
      : `Needs ${scopes.join(" and ")}.`;
  const optional = (route.optionalScopes ?? []).map((extra) => ` With ${extra.scope} it also returns \`${extra.adds}\`.`).join("");
  return {
    operationId: route.id,
    summary: route.summary,
    description: `${route.description} ${auth}${optional}`,
    tags: [route.group],
    ...(route.public ? { security: [] } : { security: [{ bearerAuth: [] }] }),
    "x-scopes": scopes,
    parameters: parametersOf(route),
    ...(route.body
      ? { requestBody: { required: true, content: { "application/json": { schema: jsonSchemaOf(route.body, "input") } } } }
      : {}),
    responses: {
      [String(route.status ?? 200)]: {
        description: route.summary,
        content: { "application/json": { schema: route.response ? jsonSchemaOf(route.response) : { type: "object" } } },
      },
      ...(route.public
        ? {}
        : {
            "401": errorResponse("Missing, unknown, revoked or expired token."),
            "402": errorResponse("The workspace's plan is not active."),
            "403": errorResponse("The token lacks a scope this route needs."),
            ...(route.path.includes("{id}") ? { "404": errorResponse("No such record in this workspace.") } : {}),
            ...(route.write ? { "409": errorResponse("The project is closed, the record already exists, or an Idempotency-Key conflicts.") } : {}),
            "422": errorResponse(route.body ? "A query parameter or body field is unknown or invalid." : "A query parameter is unknown or invalid."),
            "429": errorResponse("Rate limited. See Retry-After."),
          }),
    },
  };
}

export function buildOpenApiDocument(origin: string): JsonObject {
  const paths: Record<string, Record<string, JsonObject>> = {};
  for (const route of V1_ROUTES) {
    const key = route.path.replace(/^\/api\/v1/, "");
    paths[key] = { ...(paths[key] ?? {}), [route.method.toLowerCase()]: operationOf(route) };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Production Engine REST API",
      version: "1",
      description:
        "Read and write a Production Engine workspace's projects, shoot days, deliverables, review notes and external links. Authenticate with a workspace API token that holds scopes. Documentation: https://production-engine.com/developers/rest",
    },
    servers: [{ url: `${origin}/api/v1` }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description: `A workspace API token (pe_...). Scopes: ${offeredScopes()
            .map((scope) => `${scope}: ${V1_SCOPE_DESCRIPTIONS[scope]}`)
            .join(" ")}`,
        },
      },
      schemas: { Error: errorSchema },
    },
    paths,
  };
}
