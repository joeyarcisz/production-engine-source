/**
 * The REST endpoint reference at /developers/rest/endpoints, read from the
 * route registry and the zod schemas the routes validate with. Nothing here
 * is typed by hand except the example responses, which the docs test checks
 * against the same schemas.
 */
import { V1_ROUTES, type V1Route, type V1RouteGroup } from "@/lib/api-v1/registry";
import { jsonSchemaOf, parametersOf } from "@/lib/api-v1/openapi";
import { DOCS_ORIGIN } from "@/lib/developer-docs/discovery";
import { EXAMPLE_PATH_IDS, REST_REQUEST_EXAMPLES, REST_RESPONSE_EXAMPLES } from "@/lib/developer-docs/rest-examples";

type JsonSchema = {
  type?: string | string[];
  enum?: unknown[];
  format?: string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  anyOf?: JsonSchema[];
};

export type RestField = { name: string; type: string; description: string };
export type RestBodyField = RestField & { required: boolean };
export type RestParam = { name: string; where: string; required: boolean; type: string; description: string };

export type RestEndpointDoc = {
  route: V1Route;
  anchor: string;
  params: RestParam[];
  fields: RestField[];
  /** A write route's JSON body fields; empty for a read. */
  bodyFields: RestBodyField[];
  exampleRequest: string;
  exampleResponse: string | null;
};

export const REST_GROUP_TITLES: Record<V1RouteGroup, string> = {
  workspace: "Workspace",
  projects: "Projects and links",
  schedule: "Shoot days",
  deliverables: "Deliverables, versions and review notes",
  contacts: "Clients and contacts",
  crew: "Crew",
  locations: "Locations",
  media: "Media drives",
  webhooks: "Webhook endpoints",
};

/** A short type for a JSON schema node: `string`, `integer or null`, one of the enum values. */
function typeOf(schema: JsonSchema): string {
  if (schema.anyOf) {
    const parts = schema.anyOf.map(typeOf);
    return [...new Set(parts)].join(" or ");
  }
  if (schema.enum) return `one of ${schema.enum.map((value) => String(value)).join(", ")}`;
  if (schema.type === "array") return `array of ${schema.items ? typeOf(schema.items) : "values"}`;
  if (schema.format === "date") return "date (YYYY-MM-DD)";
  if (schema.format === "date-time") return "timestamp (UTC)";
  if (Array.isArray(schema.type)) return schema.type.join(" or ");
  return schema.type ?? "any";
}

/** The object inside a node, looking through `or null` and arrays. */
function objectIn(schema: JsonSchema): JsonSchema | null {
  if (schema.properties) return schema;
  if (schema.items) return objectIn(schema.items);
  for (const branch of schema.anyOf ?? []) {
    const found = objectIn(branch);
    if (found) return found;
  }
  return null;
}

function descriptionOf(schema: JsonSchema): string {
  if (schema.description) return schema.description;
  for (const branch of schema.anyOf ?? []) if (branch.description) return branch.description;
  return "";
}

/** Every field of an object, nested objects flattened as `parent.child` and arrays as `parent[].child`. */
export function fieldsOf(schema: JsonSchema, prefix = ""): RestField[] {
  const rows: RestField[] = [];
  for (const [key, child] of Object.entries(schema.properties ?? {})) {
    const name = `${prefix}${key}`;
    const inner = objectIn(child);
    const isArray = child.type === "array" || (child.anyOf ?? []).some((branch) => branch.type === "array");
    rows.push({
      name,
      type: inner ? (isArray ? (typeOf(child).includes("null") ? "array or null" : "array") : typeOf(child).includes("null") ? "object or null" : "object") : typeOf(child),
      description: descriptionOf(child),
    });
    if (inner) rows.push(...fieldsOf(inner, `${name}${isArray ? "[]" : ""}.`));
  }
  return rows;
}

function examplePath(route: V1Route): string {
  const [, , , resource] = route.path.split("/");
  return route.path.replace("{id}", EXAMPLE_PATH_IDS[resource ?? ""] ?? "ID");
}

export function restEndpointDocs(): RestEndpointDoc[] {
  return V1_ROUTES.map((route) => {
    const response = route.response ? (jsonSchemaOf(route.response) as JsonSchema) : null;
    const item = route.list && response?.properties?.data?.items ? response.properties.data.items : response;
    const params = parametersOf(route).map((param) => {
      const schema = param.schema as JsonSchema;
      return {
        name: String(param.name),
        where: String(param.in),
        required: Boolean(param.required),
        type: typeOf(schema),
        description: String(param.description ?? (param.in === "path" ? "The record's id." : "")),
      };
    });
    const url = `${DOCS_ORIGIN}${examplePath(route)}`;
    const example = route.id === "getOpenApi" ? null : REST_RESPONSE_EXAMPLES[route.id];
    const bodySchema = route.body ? (jsonSchemaOf(route.body, "input") as JsonSchema) : null;
    const bodyFields = bodySchema
      ? fieldsOf(bodySchema).map((field) => ({ ...field, required: (bodySchema.required ?? []).includes(field.name) }))
      : [];
    const requestBody = REST_REQUEST_EXAMPLES[route.id];
    const exampleRequest = route.public
      ? `curl ${url}`
      : [
          `curl${route.method === "GET" ? "" : ` -X ${route.method}`} ${url}`,
          `  -H "Authorization: Bearer $PE_TOKEN"`,
          ...(route.method === "POST" ? [`  -H "Idempotency-Key: $(uuidgen)"`] : []),
          ...(requestBody ? [`  -H "Content-Type: application/json"`, `  -d '${JSON.stringify(requestBody)}'`] : []),
        ].join(" \\\n");
    return {
      route,
      anchor: route.id,
      params,
      fields: item ? fieldsOf(item) : [],
      bodyFields,
      exampleRequest,
      exampleResponse: example === null ? null : JSON.stringify(example, null, 2),
    };
  });
}
