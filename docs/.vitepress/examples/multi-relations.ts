// Workspaces of several files whose files relate to each other (the demo's "Several files" group, its stories): each
// set in two versions, with changes inside the shared and imported files as well as in the files that use them.
//
// Protobuf: a set of .proto files is one input (`{ proto: { path: text } }`, as the demo reads the .proto files chosen
// together); `proto-separate` gives the same files one workspace file each.
// OpenAPI: one workspace file per YAML file, their `$ref`s between files resolved by the workspace.
import type { ApiFile, FilePairing } from '../../../src/core/files'

export interface MultiSet {
  id: string
  label: string
  before: () => ApiFile[]
  after: () => ApiFile[]
  pairs?: FilePairing
}

const text = (path: string, t: string): ApiFile => ({ path, source: { text: t, name: path } })
/** the .proto files of one set as one input: the first file's path names it */
const protoSet = (path: string, files: Record<string, string>): ApiFile => ({ path, source: { proto: files } })
/** the .proto files of one set, one workspace file each */
const protoEach = (files: Record<string, string>): ApiFile[] => Object.entries(files).map(([p, t]) => text(p, t))

// ------------------------------------------------------------------------------------------------ Protobuf: shared files

// common/money.proto and common/pagination.proto are imported by orders.proto and billing.proto (billing does not use
// pagination); the enum and the oneof of pagination.proto are used by orders.proto; well-known types: Timestamp,
// Empty, Any; types of another package by their fully-qualified names.
const moneyV1 = `syntax = "proto3";
package acme.common.v1;

// An amount of money in a currency
message Money {
  // ISO 4217 code: EUR, USD
  string currency_code = 1;
  // The whole units of the amount
  int64 units = 2;
  // Nano units of the amount (10^-9)
  int32 nanos = 3;
}
`

const moneyV2 = `syntax = "proto3";
package acme.common.v1;

// An amount of money in a currency
message Money {
  // ISO 4217 code: EUR, USD
  string currency_code = 1;
  // The whole units of the amount
  int64 units = 2;
  // Nano units of the amount (10^-9)
  int32 nanos = 3 [deprecated = true];
  // Minor units (cents) of the amount, replaces nanos
  int64 minor_units = 4;
}
`

const paginationV1 = `syntax = "proto3";
package acme.common.v1;

// The order of a page's items
enum SortOrder {
  SORT_ORDER_UNSPECIFIED = 0;
  SORT_ORDER_ASC = 1;
  SORT_ORDER_DESC = 2;
}

// Which page to return
message PageRequest {
  // At most 100
  int32 page_size = 1;
  // Where the page starts
  oneof cursor {
    string page_token = 2;
    int32 offset = 3;
  }
  SortOrder order = 4;
}

message PageResponse {
  string next_page_token = 1;
  int32 total_size = 2;
}
`

const paginationV2 = `syntax = "proto3";
package acme.common.v1;

// The order of a page's items
enum SortOrder {
  SORT_ORDER_UNSPECIFIED = 0;
  SORT_ORDER_ASC = 1;
  SORT_ORDER_DESC = 2;
  SORT_ORDER_RELEVANCE = 3;
}

// Which page to return
message PageRequest {
  // At most 50
  int32 page_size = 1;
  // Where the page starts
  oneof cursor {
    string page_token = 2;
    int32 offset = 3;
    string after_id = 5;
  }
  SortOrder order = 4;
}

message PageResponse {
  string next_page_token = 1;
  int32 total_size = 2;
}
`

const ordersV1 = `syntax = "proto3";
package acme.orders.v1;

import "common/money.proto";
import "common/pagination.proto";
import "google/protobuf/empty.proto";
import "google/protobuf/timestamp.proto";

// Orders of the shop
service Orders {
  // A page of orders
  rpc ListOrders(ListOrdersRequest) returns (ListOrdersResponse);
  rpc GetOrder(GetOrderRequest) returns (Order);
  rpc CancelOrder(GetOrderRequest) returns (google.protobuf.Empty);
}

message Order {
  string id = 1;
  acme.common.v1.Money total = 2;
  google.protobuf.Timestamp created_at = 3;
}

message ListOrdersRequest {
  acme.common.v1.PageRequest page = 1;
}

message ListOrdersResponse {
  repeated Order orders = 1;
  acme.common.v1.PageResponse page = 2;
}

message GetOrderRequest {
  string id = 1;
}
`

const ordersV2 = `syntax = "proto3";
package acme.orders.v1;

import "common/money.proto";
import "common/pagination.proto";
import "google/protobuf/empty.proto";
import "google/protobuf/timestamp.proto";

// Orders of the shop
service Orders {
  // A page of orders
  rpc ListOrders(ListOrdersRequest) returns (ListOrdersResponse);
  rpc GetOrder(GetOrderRequest) returns (Order);
  rpc CancelOrder(GetOrderRequest) returns (google.protobuf.Empty);
  // Orders of one customer, newest first
  rpc ListCustomerOrders(ListOrdersRequest) returns (ListOrdersResponse);
}

message Order {
  string id = 1;
  acme.common.v1.Money total = 2;
  google.protobuf.Timestamp created_at = 3;
  acme.common.v1.Money tax = 4;
}

message ListOrdersRequest {
  acme.common.v1.PageRequest page = 1;
  string customer_id = 2;
}

message ListOrdersResponse {
  repeated Order orders = 1;
  acme.common.v1.PageResponse page = 2;
}

message GetOrderRequest {
  string id = 1;
}
`

const billingV1 = `syntax = "proto3";
package acme.billing.v1;

import "common/money.proto";
import "google/protobuf/any.proto";
import "google/protobuf/timestamp.proto";

// Invoices and charges
service Billing {
  rpc Charge(ChargeRequest) returns (Invoice);
}

message ChargeRequest {
  string order_id = 1;
  acme.common.v1.Money amount = 2;
}

message Invoice {
  string id = 1;
  acme.common.v1.Money amount = 2;
  google.protobuf.Timestamp issued_at = 3;
  // Provider-specific details
  repeated google.protobuf.Any details = 4;
}
`

const billingV2 = `syntax = "proto3";
package acme.billing.v1;

import "common/money.proto";
import "google/protobuf/any.proto";
import "google/protobuf/timestamp.proto";

// Invoices and charges
service Billing {
  rpc Charge(ChargeRequest) returns (Invoice);
}

message ChargeRequest {
  string order_id = 1;
  acme.common.v1.Money amount = 2;
  // Charge again with the same key: no second charge
  string idempotency_key = 3;
}

message Invoice {
  string id = 1;
  acme.common.v1.Money amount = 5;
  google.protobuf.Timestamp issued_at = 3;
  // Provider-specific details
  repeated google.protobuf.Any details = 4;
}
`

const SHARED_V1 = {
  'orders.proto': ordersV1,
  'billing.proto': billingV1,
  'common/money.proto': moneyV1,
  'common/pagination.proto': paginationV1,
}
const SHARED_V2 = {
  'orders.proto': ordersV2,
  'billing.proto': billingV2,
  'common/money.proto': moneyV2,
  'common/pagination.proto': paginationV2,
}

// ------------------------------------------------------------------------------------------------ Protobuf: imports

// catalog.proto imports product.proto, which re-exports unit.proto (`import public`): catalog uses Unit without
// importing unit.proto. A diamond: catalog imports product.proto and tax.proto, both import common/currency.proto.
// A chain catalog → product → currency. vendor/geo/v1/region.proto is imported but not one of the files.
const currencyV1 = `syntax = "proto3";
package acme.common.v1;

enum Currency {
  CURRENCY_UNSPECIFIED = 0;
  EUR = 1;
  USD = 2;
}
`

const currencyV2 = `syntax = "proto3";
package acme.common.v1;

enum Currency {
  CURRENCY_UNSPECIFIED = 0;
  EUR = 1;
  USD = 2;
  GBP = 3;
}
`

const unitV1 = `syntax = "proto3";
package acme.model.v1;

enum Unit {
  UNIT_UNSPECIFIED = 0;
  PIECE = 1;
  KILOGRAM = 2;
}

message Quantity {
  double value = 1;
  Unit unit = 2;
}
`

const unitV2 = `syntax = "proto3";
package acme.model.v1;

enum Unit {
  UNIT_UNSPECIFIED = 0;
  PIECE = 1;
  KILOGRAM = 2;
  LITRE = 3;
}

message Quantity {
  // Never negative
  double value = 1;
  Unit unit = 2;
}
`

const productV1 = `syntax = "proto3";
package acme.model.v1;

import public "model/unit.proto";
import "common/currency.proto";

message Product {
  string sku = 1;
  string title = 2;
  Quantity stock = 3;
  int64 price_minor = 4;
  .acme.common.v1.Currency currency = 5;
}
`

const productV2 = `syntax = "proto3";
package acme.model.v1;

import public "model/unit.proto";
import "common/currency.proto";

message Product {
  string sku = 1;
  string title = 2;
  Quantity stock = 3;
  int64 price_minor = 4;
  .acme.common.v1.Currency currency = 5;
  repeated string tags = 6;
}
`

const taxV1 = `syntax = "proto3";
package acme.model.v1;

import "common/currency.proto";

message TaxRate {
  string region = 1;
  double rate = 2;
  acme.common.v1.Currency currency = 3;
}
`

const taxV2 = `syntax = "proto3";
package acme.model.v1;

import "common/currency.proto";

message TaxRate {
  string region = 1;
  // A decimal as text: "0.19"
  string rate = 2;
  acme.common.v1.Currency currency = 3;
}
`

const catalogV1 = `syntax = "proto3";
package acme.catalog.v1;

import "model/product.proto";
import "model/tax.proto";
import "vendor/geo/v1/region.proto";

service Catalog {
  rpc SearchProducts(SearchRequest) returns (SearchResponse);
}

message SearchRequest {
  string query = 1;
  // product.proto re-exports Unit (import public)
  acme.model.v1.Unit unit = 2;
  vendor.geo.v1.Region region = 3;
}

message SearchResponse {
  repeated acme.model.v1.Product products = 1;
  acme.model.v1.TaxRate tax = 2;
}
`

const catalogV2 = `syntax = "proto3";
package acme.catalog.v1;

import "model/product.proto";
import "model/tax.proto";
import "vendor/geo/v1/region.proto";

service Catalog {
  rpc SearchProducts(SearchRequest) returns (SearchResponse);
  rpc GetProduct(GetProductRequest) returns (acme.model.v1.Product);
}

message SearchRequest {
  string query = 1;
  // product.proto re-exports Unit (import public)
  acme.model.v1.Unit unit = 2;
  vendor.geo.v1.Region region = 3;
  int32 limit = 4;
}

message SearchResponse {
  repeated acme.model.v1.Product products = 1;
  acme.model.v1.TaxRate tax = 2;
}

message GetProductRequest {
  string sku = 1;
}
`

const IMPORTS_V1 = {
  'catalog.proto': catalogV1,
  'model/product.proto': productV1,
  'model/unit.proto': unitV1,
  'model/tax.proto': taxV1,
  'common/currency.proto': currencyV1,
}
const IMPORTS_V2 = {
  'catalog.proto': catalogV2,
  'model/product.proto': productV2,
  'model/unit.proto': unitV2,
  'model/tax.proto': taxV2,
  'common/currency.proto': currencyV2,
}

// ------------------------------------------------------------------------------------------------ Protobuf: extend

// options.proto defines custom options (extend google.protobuf.FieldOptions, MessageOptions, MethodOptions) that
// users.proto uses; resource.proto (proto2) declares an extension range that audit.proto fills (a top-level extend and
// one nested in a message).
const optionsV1 = `syntax = "proto3";
package acme.options;

import "google/protobuf/descriptor.proto";

extend google.protobuf.FieldOptions {
  // The field holds personal data: masked in logs
  bool sensitive = 50001;
  // The unit of a measured value
  string unit = 50002;
}

extend google.protobuf.MessageOptions {
  // The table a message is stored in
  string table = 50010;
}

extend google.protobuf.MethodOptions {
  bool idempotent = 50020;
}
`

const optionsV2 = `syntax = "proto3";
package acme.options;

import "google/protobuf/descriptor.proto";

extend google.protobuf.FieldOptions {
  // The field holds personal data: masked in logs
  bool sensitive = 50001;
  // The unit of a measured value
  string unit = 50002;
  // Kept for at most this many days
  int32 retention_days = 50003;
}

extend google.protobuf.MessageOptions {
  // The table a message is stored in
  string table = 50010;
}

extend google.protobuf.MethodOptions {
  bool idempotent = 50020;
}
`

const resourceV1 = `syntax = "proto2";
package acme.legacy;

// A stored resource; other files add fields by extensions
message Resource {
  required string id = 1;
  optional string name = 2;
  extensions 100 to 199;
}
`

const resourceV2 = `syntax = "proto2";
package acme.legacy;

// A stored resource; other files add fields by extensions
message Resource {
  required string id = 1;
  optional string name = 2;
  optional string owner = 3;
  extensions 100 to 299;
}
`

const auditV1 = `syntax = "proto2";
package acme.audit;

import "legacy/resource.proto";

extend acme.legacy.Resource {
  optional string created_by = 100;
  optional int64 created_at_ms = 101;
}

message AuditInfo {
  extend acme.legacy.Resource {
    optional AuditInfo audit = 110;
  }
  optional string reason = 1;
}
`

const auditV2 = `syntax = "proto2";
package acme.audit;

import "legacy/resource.proto";

extend acme.legacy.Resource {
  optional string created_by = 100;
  optional string created_at = 101;
  optional string deleted_by = 102;
}

message AuditInfo {
  extend acme.legacy.Resource {
    optional AuditInfo audit = 110;
  }
  optional string reason = 1;
}
`

const usersV1 = `syntax = "proto3";
package acme.users.v1;

import "acme/options.proto";
import "legacy/resource.proto";

service Users {
  rpc GetUser(GetUserRequest) returns (User) {
    option (acme.options.idempotent) = true;
  }
}

message User {
  option (acme.options.table) = "users";
  string id = 1;
  string email = 2 [(acme.options.sensitive) = true];
  int32 height = 3 [(acme.options.unit) = "cm"];
  acme.legacy.Resource resource = 4;
}

message GetUserRequest {
  string id = 1;
}
`

const usersV2 = `syntax = "proto3";
package acme.users.v1;

import "acme/options.proto";
import "legacy/resource.proto";

service Users {
  rpc GetUser(GetUserRequest) returns (User) {
    option (acme.options.idempotent) = true;
  }
}

message User {
  option (acme.options.table) = "app_users";
  string id = 1;
  string email = 2 [(acme.options.sensitive) = true, (acme.options.retention_days) = 30];
  int32 height = 3 [(acme.options.unit) = "mm"];
  acme.legacy.Resource resource = 4;
  string phone = 5 [(acme.options.sensitive) = true];
}

message GetUserRequest {
  string id = 1;
}
`

const EXTEND_V1 = {
  'users.proto': usersV1,
  'acme/options.proto': optionsV1,
  'legacy/resource.proto': resourceV1,
  'legacy/audit.proto': auditV1,
}
const EXTEND_V2 = {
  'users.proto': usersV2,
  'acme/options.proto': optionsV2,
  'legacy/resource.proto': resourceV2,
  'legacy/audit.proto': auditV2,
}

// ------------------------------------------------------------------------------------------------ OpenAPI: shared files

// common.yaml: Error, Money (→ Currency, transitive), Currency, Pagination, Address; responses.yaml: parameters and
// responses (NotFound → common.yaml's Error: a shared file using another). orders.yaml uses Money, Pagination, the
// parameters and NotFound, and a schema of legacy.yaml (not one of the files); billing.yaml uses Money and Error only;
// customers.yaml uses Address and Pagination; events.yaml (AsyncAPI) uses Money.
const commonV1 = `components:
  schemas:
    Error:
      type: object
      required: [code, message]
      properties:
        code: { type: string }
        message: { type: string }
    Money:
      type: object
      required: [amount, currency]
      properties:
        amount: { type: string, description: 'A decimal as text: "12.50"' }
        currency: { $ref: '#/components/schemas/Currency' }
    Currency:
      type: string
      enum: [EUR, USD]
    Pagination:
      type: object
      properties:
        nextToken: { type: string }
        total: { type: integer }
    Address:
      type: object
      required: [line1, city]
      properties:
        line1: { type: string }
        city: { type: string }
        postcode: { type: string }
`

const commonV2 = `components:
  schemas:
    Error:
      type: object
      required: [code, message]
      properties:
        code: { type: string }
        message: { type: string }
        details: { type: array, items: { type: string } }
        traceId: { type: string, description: The trace to quote to support }
    Money:
      type: object
      required: [amount, currency]
      properties:
        amount: { type: string, description: 'A decimal as text: "12.50"', pattern: '^-?\\d+(\\.\\d{1,2})?$' }
        currency: { $ref: '#/components/schemas/Currency' }
    Currency:
      type: string
      enum: [EUR, USD, GBP]
    Pagination:
      type: object
      properties:
        nextToken: { type: string }
        total: { type: integer }
    Address:
      type: object
      required: [line1, city, country]
      properties:
        line1: { type: string }
        city: { type: string }
        postcode: { type: string }
        country: { type: string, description: ISO 3166-1 alpha-2 }
`

const responsesV1 = `components:
  parameters:
    PageLimit:
      name: limit
      in: query
      description: How many items to return
      schema: { type: integer, minimum: 1, maximum: 100 }
    PageToken:
      name: pageToken
      in: query
      schema: { type: string }
  headers:
    RequestId:
      description: The id of the request, for support
      schema: { type: string }
  responses:
    BadRequest:
      description: The request is malformed
      content:
        application/json:
          schema: { $ref: './common.yaml#/components/schemas/Error' }
    NotFound:
      description: Not found
      content:
        application/json:
          schema: { $ref: './common.yaml#/components/schemas/Error' }
    Conflict:
      description: The item changed in the meantime
      content:
        application/json:
          schema: { $ref: './common.yaml#/components/schemas/Error' }
    Unexpected:
      description: An unexpected error
      headers:
        x-request-id: { $ref: '#/components/headers/RequestId' }
      content:
        application/json:
          schema: { $ref: './common.yaml#/components/schemas/Error' }
`

const responsesV2 = `components:
  parameters:
    PageLimit:
      name: limit
      in: query
      description: How many items to return
      schema: { type: integer, minimum: 1, maximum: 50 }
    PageToken:
      name: pageToken
      in: query
      schema: { type: string }
  headers:
    RequestId:
      description: The id of the request, for support
      schema: { type: string, format: uuid }
  responses:
    BadRequest:
      description: The request is malformed or failed validation
      content:
        application/json:
          schema: { $ref: './common.yaml#/components/schemas/Error' }
    NotFound:
      description: No such item
      content:
        application/json:
          schema: { $ref: './common.yaml#/components/schemas/Error' }
    Conflict:
      description: The item changed in the meantime
      content:
        application/json:
          schema: { $ref: './common.yaml#/components/schemas/Error' }
    Unexpected:
      description: An unexpected error
      headers:
        x-request-id: { $ref: '#/components/headers/RequestId' }
        Retry-After:
          description: Seconds to wait before retrying
          schema: { type: integer }
      content:
        application/json:
          schema: { $ref: './common.yaml#/components/schemas/Error' }
`

const ordersApiV1 = `openapi: 3.1.0
info:
  title: Orders
  version: 1.0.0
paths:
  /orders:
    get:
      summary: List orders
      parameters:
        - $ref: './responses.yaml#/components/parameters/PageLimit'
        - $ref: './responses.yaml#/components/parameters/PageToken'
      responses:
        '200':
          description: A page of orders
          content:
            application/json:
              schema:
                type: object
                properties:
                  items:
                    type: array
                    items: { $ref: '#/components/schemas/Order' }
                  page: { $ref: './common.yaml#/components/schemas/Pagination' }
        '400': { $ref: './responses.yaml#/components/responses/BadRequest' }
        default: { $ref: './responses.yaml#/components/responses/Unexpected' }
  /orders/{orderId}:
    get:
      summary: Find an order
      parameters:
        - { name: orderId, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The order
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Order' }
        '404': { $ref: './responses.yaml#/components/responses/NotFound' }
        '410':
          description: The order was archived
          content:
            application/json:
              schema: { $ref: './common.yaml#/components/schemas/Error' }
        default: { $ref: './responses.yaml#/components/responses/Unexpected' }
components:
  schemas:
    Order:
      type: object
      required: [id, total]
      properties:
        id: { type: string }
        total: { $ref: './common.yaml#/components/schemas/Money' }
        legacyId: { $ref: './legacy.yaml#/components/schemas/LegacyId' }
`

const ordersApiV2 = `openapi: 3.1.0
info:
  title: Orders
  version: 1.1.0
paths:
  /orders:
    get:
      summary: List orders
      parameters:
        - $ref: './responses.yaml#/components/parameters/PageLimit'
        - $ref: './responses.yaml#/components/parameters/PageToken'
      responses:
        '200':
          description: A page of orders
          content:
            application/json:
              schema:
                type: object
                properties:
                  items:
                    type: array
                    items: { $ref: '#/components/schemas/Order' }
                  page: { $ref: './common.yaml#/components/schemas/Pagination' }
        '400': { $ref: './responses.yaml#/components/responses/BadRequest' }
        default: { $ref: './responses.yaml#/components/responses/Unexpected' }
  /orders/{orderId}:
    get:
      summary: Find an order
      parameters:
        - { name: orderId, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The order
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Order' }
        '404': { $ref: './responses.yaml#/components/responses/NotFound' }
        default: { $ref: './responses.yaml#/components/responses/Unexpected' }
    delete:
      summary: Cancel an order
      parameters:
        - { name: orderId, in: path, required: true, schema: { type: string } }
      responses:
        '204': { description: Cancelled }
        '404': { $ref: './responses.yaml#/components/responses/NotFound' }
        '409':
          description: The order has shipped and can no longer be cancelled
          content:
            application/json:
              schema: { $ref: './common.yaml#/components/schemas/Error' }
        default: { $ref: './responses.yaml#/components/responses/Unexpected' }
components:
  schemas:
    Order:
      type: object
      required: [id, total]
      properties:
        id: { type: string }
        total: { $ref: './common.yaml#/components/schemas/Money' }
        shipping: { $ref: './common.yaml#/components/schemas/Address' }
        legacyId: { $ref: './legacy.yaml#/components/schemas/LegacyId' }
`

const billingApiV1 = `openapi: 3.0.3
info:
  title: Billing
  version: 2.0.0
paths:
  /invoices/{invoiceId}:
    get:
      summary: Find an invoice
      parameters:
        - { name: invoiceId, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The invoice
          content:
            application/json:
              schema:
                type: object
                properties:
                  id: { type: string }
                  amount: { $ref: './common.yaml#/components/schemas/Money' }
        '404':
          description: No such invoice
          content:
            application/json:
              schema: { $ref: './common.yaml#/components/schemas/Error' }
        default:
          description: An error
          content:
            application/json:
              schema: { $ref: './common.yaml#/components/schemas/Error' }
`

const billingApiV2 = `openapi: 3.0.3
info:
  title: Billing
  version: 2.0.0
paths:
  /invoices/{invoiceId}:
    get:
      summary: Find an invoice
      parameters:
        - { name: invoiceId, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The invoice
          content:
            application/json:
              schema:
                type: object
                properties:
                  id: { type: string }
                  amount: { $ref: './common.yaml#/components/schemas/Money' }
                  tax: { $ref: './common.yaml#/components/schemas/Money' }
        '403':
          description: The invoice belongs to another account
          content:
            application/json:
              schema: { $ref: './common.yaml#/components/schemas/Error' }
        '404':
          description: No such invoice
          content:
            application/json:
              schema: { $ref: './common.yaml#/components/schemas/Error' }
        default:
          description: An error
          content:
            application/json:
              schema: { $ref: './common.yaml#/components/schemas/Error' }
`

const customersApiV1 = `openapi: 3.1.0
info:
  title: Customers
  version: 0.3.0
paths:
  /customers:
    get:
      summary: List customers
      parameters:
        - $ref: './responses.yaml#/components/parameters/PageLimit'
      responses:
        '200':
          description: A page of customers
          content:
            application/json:
              schema:
                type: object
                properties:
                  items:
                    type: array
                    items:
                      type: object
                      properties:
                        id: { type: string }
                        address: { $ref: './common.yaml#/components/schemas/Address' }
                  page: { $ref: './common.yaml#/components/schemas/Pagination' }
        '400': { $ref: './responses.yaml#/components/responses/BadRequest' }
        default: { $ref: './responses.yaml#/components/responses/Unexpected' }
`

const customersApiV2 = customersApiV1.replace('version: 0.3.0', 'version: 0.4.0')

const eventsApiV1 = `asyncapi: 3.0.0
info:
  title: Order events
  version: 1.0.0
channels:
  orderPaid:
    address: order.paid
    messages:
      orderPaid:
        payload:
          type: object
          required: [orderId, amount]
          properties:
            orderId: { type: string }
            amount: { $ref: './common.yaml#/components/schemas/Money' }
operations:
  onOrderPaid:
    action: send
    summary: An order was paid
    channel: { $ref: '#/channels/orderPaid' }
`

const eventsApiV2 = eventsApiV1.replace('version: 1.0.0', 'version: 1.0.1')

// ------------------------------------------------------------------------------------------------ OpenAPI: a split API

// one API over several files: the root's paths are path items of paths/*.yaml; a schema file per schema, one whole-file
// reference (`./money.yaml`, no fragment) and one into a folder above (`../../shared/schemas/address.yaml`).
const rootV1 = `openapi: 3.1.0
info:
  title: Pet shop
  version: 3.0.0
paths:
  /pets:
    $ref: './paths/pets.yaml'
  /pets/{petId}:
    $ref: './paths/pet.yaml'
components:
  schemas:
    Pet:
      $ref: './schemas/pet.yaml'
`

const rootV2 = rootV1.replace('version: 3.0.0', 'version: 3.1.0')

const petsPathV1 = `get:
  summary: List pets
  responses:
    '200':
      description: Pets
      content:
        application/json:
          schema:
            type: array
            items: { $ref: '../schemas/pet.yaml' }
    default:
      description: An unexpected error
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
post:
  summary: Add a pet
  requestBody:
    required: true
    content:
      application/json:
        schema: { $ref: '../schemas/pet.yaml' }
  responses:
    '201':
      description: Added
      headers:
        Location:
          description: The URL of the new pet
          schema: { type: string, format: uri }
    '400':
      description: The pet is invalid
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
    '409':
      description: A pet with this name exists
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
`

const petsPathV2 = `get:
  summary: List pets
  parameters:
    - name: species
      in: query
      schema: { type: string, enum: [dog, cat] }
  responses:
    '200':
      description: Pets
      content:
        application/json:
          schema:
            type: array
            items: { $ref: '../schemas/pet.yaml' }
    '400':
      description: Unknown species
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
    default:
      description: An unexpected error
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
post:
  summary: Add a pet
  requestBody:
    required: true
    content:
      application/json:
        schema: { $ref: '../schemas/pet.yaml' }
  responses:
    '201':
      description: Added
      headers:
        Location:
          description: The URL of the new pet
          schema: { type: string, format: uri }
    '400':
      description: The pet is invalid
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
    '409':
      description: A pet with this name exists
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
    default:
      description: An unexpected error
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
`

const petPathV1 = `parameters:
  - { name: petId, in: path, required: true, schema: { type: string } }
get:
  summary: Find a pet
  responses:
    '200':
      description: The pet
      content:
        application/json:
          schema: { $ref: '../schemas/pet.yaml' }
    '404':
      description: No pet with this id
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
delete:
  summary: Remove a pet
  responses:
    '204': { description: Removed }
    '404':
      description: No pet with this id
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
`

const petPathV2 = `parameters:
  - { name: petId, in: path, required: true, schema: { type: string } }
get:
  summary: Find a pet
  responses:
    '200':
      description: The pet
      content:
        application/json:
          schema: { $ref: '../schemas/pet.yaml' }
    '404':
      description: No pet with this id
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
patch:
  summary: Change a pet
  requestBody:
    content:
      application/json:
        schema: { $ref: '../schemas/pet.yaml' }
  responses:
    '200': { description: Changed }
    '400':
      description: The change is invalid
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
    '404':
      description: No pet with this id
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
delete:
  summary: Remove a pet
  responses:
    '204': { description: Removed }
    '404':
      description: No pet with this id
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
    '409':
      description: The pet is reserved and cannot be removed
      content:
        application/json:
          schema: { $ref: '../schemas/error.yaml' }
`

const petSchemaV1 = `type: object
required: [id, name]
properties:
  id: { type: string, readOnly: true }
  name: { type: string }
  price: { $ref: './money.yaml' }
  shelter: { $ref: '../../shared/schemas/address.yaml' }
`

const petSchemaV2 = `type: object
required: [id, name]
properties:
  id: { type: string, readOnly: true }
  name: { type: string, maxLength: 64 }
  species: { type: string, enum: [dog, cat] }
  price: { $ref: './money.yaml' }
  shelter: { $ref: '../../shared/schemas/address.yaml' }
`

const errorSchemaV1 = `type: object
required: [code, message]
properties:
  code: { type: integer }
  message: { type: string }
`

const errorSchemaV2 = `type: object
required: [code, message]
properties:
  code: { type: string, description: 'A machine-readable code, e.g. NOT_FOUND' }
  message: { type: string }
  details: { type: array, items: { type: string } }
`

const moneySchemaV1 = `type: object
required: [amount, currency]
properties:
  amount: { type: number }
  currency: { type: string }
`

const moneySchemaV2 = `type: object
required: [amount, currency]
properties:
  amount: { type: string, description: 'A decimal as text: "12.50"' }
  currency: { type: string, enum: [EUR, USD] }
`

const addressSchemaV1 = `type: object
required: [city]
properties:
  street: { type: string }
  city: { type: string }
`

const addressSchemaV2 = `type: object
required: [city, country]
properties:
  street: { type: string }
  city: { type: string }
  country: { type: string }
`

// ------------------------------------------------------------------------------------------------ Protobuf: a oneof over imports
// Only the imported file changes: the rpc of the service file takes a message with a oneof whose member reaches the
// changed messages through a chain of references (MetricsEvent → AccountMetrics → AccountData, SymbolDirectionShare →
// SymbolCurrencies). Two later members reach changes too (Done → WindowSummary: a type changed, breaking; Err →
// ErrorInfo: a field added and a description replaced), so the members' list has changed ones; the others use nothing
// that changed.
const metricsSvc = `syntax = "proto3";
package tmc.v1;
import "data.proto";

service TraderMetricsService {
  // Single bidirectional stream.
  rpc MetricsMessage(stream ClientMessage) returns (stream ServerMessage);
}

message ClientMessage {
  string request_id = 1;
  oneof payload {
    Auth auth = 2;
    Closed trading_day_closed = 3;
    Metrics metrics = 4;
    MetricsEvent metrics_event = 5;
    Done metrics_done = 6;
    Err error = 7;
  }
}
message ServerMessage { string request_id = 1; }
message Auth { string token = 1; }
message Closed { int64 at = 1; }
message Metrics { int64 at = 1; }
message Done { cbridge.tmc.v1.WindowSummary summary = 1; }
message Err { cbridge.tmc.v1.ErrorInfo info = 1; }
message MetricsEvent { repeated AccountMetrics account = 1; }
message AccountMetrics {
  cbridge.tmc.v1.AccountData account = 1;
  repeated cbridge.tmc.v1.SymbolDirectionShare direction_share = 2;
  int64 window_start = 3;
  int64 window_end = 4;
}
`

const metricsData = (v2: boolean) => `syntax = "proto3";
package cbridge.tmc.v1;

message AccountData {
  int64 login = 1;
  string currency = 2;
  string broker = 3;${
    v2
      ? `
  // one unit of currency in USD
  optional int64 usd_rate = 13;
  uint32 usd_rate_digits = 14;`
      : ''
  }
}

message SymbolDirectionShare {
  string symbol = 1;
  // ${v2 ? 'required; symbol currencies' : 'required; for USD conversion'}
  SymbolCurrencies currencies = 2;${
    v2
      ? `
  int64 window_notional_deposit = 9;`
      : ''
  }
}

message SymbolCurrencies {
  string base = 1;
  // ${v2 ? 'required; profit currency' : 'required for USD conversion'}
  string profit = 2;
}

message WindowSummary {
  int64 window_start = 1;
  ${v2 ? 'string' : 'int64'} total = 2;
}

message ErrorInfo {
  // ${v2 ? 'human-readable reason, in English' : 'human-readable reason'}
  string text = 1;${
    v2
      ? `
  int32 code = 2;`
      : ''
  }
}
`

/** the files of the oneof-over-imports set (path → text) */
export const oneofImports = (v2: boolean): Record<string, string> => ({ 'svc.proto': metricsSvc, 'data.proto': metricsData(v2) })

// ------------------------------------------------------------------------------------------------ AsyncAPI: messages over imports

// The trader metrics stream of the Protobuf set above as AsyncAPI: a 2.6 operation whose message is one of the messages
// of messages.yaml, and a 3.0 channel with those messages and a reply on another channel. Each message's payload is a
// schema of payloads.yaml whose fields use the schemas of data.yaml, the only file that changes: the messages reach its
// changes two and three references deep.
const METRIC_MESSAGES = ['auth', 'tradingDayClosed', 'metrics', 'metricsEvent', 'metricsDone', 'error'] as const
const METRIC_PAYLOADS: Record<(typeof METRIC_MESSAGES)[number], [string, string, string]> = {
  auth: ['AuthResult', 'login', '{ type: integer, format: int64 }'],
  tradingDayClosed: ['TradingDayClosed', 'day', '{ type: string, format: date }'],
  metrics: ['Metrics', 'snapshot', '{ type: string }'],
  metricsEvent: ['MetricsEvent', 'account', "{ type: array, items: { $ref: './data.yaml#/components/schemas/AccountMetrics' } }"],
  metricsDone: ['Done', 'summary', "{ $ref: './data.yaml#/components/schemas/WindowSummary' }"],
  error: ['Err', 'info', "{ $ref: './data.yaml#/components/schemas/ErrorInfo' }"],
}

const metricsEventsV2 = `asyncapi: 2.6.0
info:
  title: Trader metrics
  version: 1.0.0
channels:
  trader.metrics:
    subscribe:
      operationId: onMetricsMessage
      summary: Every message of the metrics stream
      message:
        oneOf:
${METRIC_MESSAGES.map((m) => `          - $ref: './messages.yaml#/components/messages/${m}'`).join('\n')}
`

const metricsEventsV3 = `asyncapi: 3.0.0
info:
  title: Trader metrics (3.0)
  version: 1.0.0
channels:
  metrics:
    address: trader.metrics
    messages:
${METRIC_MESSAGES.map((m) => `      ${m}: { $ref: './messages.yaml#/components/messages/${m}' }`).join('\n')}
  replies:
    address: trader.metrics.replies
    messages:
${METRIC_MESSAGES.map((m) => `      ${m}: { $ref: './messages.yaml#/components/messages/${m}' }`).join('\n')}
operations:
  receiveMetrics:
    action: receive
    summary: Every message of the metrics stream, answered on the replies channel
    channel: { $ref: '#/channels/metrics' }
    reply:
      channel: { $ref: '#/channels/replies' }
`

const metricsMessages = `components:
  messages:
${METRIC_MESSAGES.map((m) => `    ${m}:\n      name: ${METRIC_PAYLOADS[m][0]}\n      payload: { $ref: './payloads.yaml#/components/schemas/${METRIC_PAYLOADS[m][0]}' }`).join('\n')}
`

const metricsPayloads = `components:
  schemas:
${METRIC_MESSAGES.map((m) => `    ${METRIC_PAYLOADS[m][0]}:\n      type: object\n      properties:\n        ${METRIC_PAYLOADS[m][1]}: ${METRIC_PAYLOADS[m][2]}`).join('\n')}
`

const metricsDataYaml = (v2: boolean) => `components:
  schemas:
    AccountMetrics:
      type: object
      properties:
        account: { $ref: '#/components/schemas/AccountData' }
        directionShare:
          type: array
          items: { $ref: '#/components/schemas/SymbolDirectionShare' }
        windowStart: { type: integer, format: int64 }
    AccountData:
      type: object
      properties:
        login: { type: integer, format: int64 }
        currency: { type: string }${
          v2
            ? `
        usdRate:
          description: One unit of currency in USD
          type: integer
          format: int64
        usdRateDigits: { type: integer }`
            : ''
        }
    SymbolDirectionShare:
      type: object
      properties:
        symbol:
          description: ${v2 ? 'Required; the symbol traded' : 'Required for USD conversion'}
          type: string
        currencies: { $ref: '#/components/schemas/SymbolCurrencies' }
    SymbolCurrencies:
      type: object
      properties:
        base: { type: string }
        profit:
          description: ${v2 ? 'Required; profit currency' : 'Required for USD conversion'}
          type: string
    WindowSummary:
      type: object
      properties:
        windowStart: { type: integer, format: int64 }
        total: { type: ${v2 ? 'string' : 'integer'} }
    ErrorInfo:
      type: object
      description: ${v2 ? 'Why the request failed, in English' : 'Why the request failed'}
      properties:
        text: { type: string }${
          v2
            ? `
        code: { type: integer }`
            : ''
        }
`

const asyncapiImports = (v2: boolean): ApiFile[] => [
  text('events.yaml', metricsEventsV2),
  text('events-v3.yaml', metricsEventsV3),
  text('messages.yaml', metricsMessages),
  text('payloads.yaml', metricsPayloads),
  text('data.yaml', metricsDataYaml(v2)),
]

// ------------------------------------------------------------------------------------------------ the sets

export const MULTI_SETS: MultiSet[] = [
  {
    id: 'multi-proto-shared',
    label: 'Protobuf: shared common files (orders, billing)',
    before: () => [protoSet('proto', SHARED_V1)],
    after: () => [protoSet('proto', SHARED_V2)],
  },
  {
    id: 'multi-proto-imports',
    label: 'Protobuf: transitive, public, diamond and missing imports',
    before: () => [protoSet('proto', IMPORTS_V1)],
    after: () => [protoSet('proto', IMPORTS_V2)],
  },
  {
    id: 'multi-proto-extend',
    label: 'Protobuf: extensions and custom options',
    before: () => [protoSet('proto', EXTEND_V1)],
    after: () => [protoSet('proto', EXTEND_V2)],
  },
  {
    id: 'multi-proto-separate',
    label: 'Protobuf: shared common files, one workspace file each',
    before: () => protoEach(SHARED_V1),
    after: () => protoEach(SHARED_V2),
  },
  {
    id: 'multi-proto-oneof-imports',
    label: 'Protobuf: a oneof member reaching changes of an imported file',
    before: () => [protoSet('proto', oneofImports(false))],
    after: () => [protoSet('proto', oneofImports(true))],
  },
  {
    id: 'multi-asyncapi-imports',
    label: 'AsyncAPI: messages reaching changes of an imported file',
    before: () => asyncapiImports(false),
    after: () => asyncapiImports(true),
  },
  {
    id: 'multi-openapi-shared',
    label: 'OpenAPI + AsyncAPI: shared schemas, parameters, responses',
    before: () => [
      text('orders.yaml', ordersApiV1),
      text('billing.yaml', billingApiV1),
      text('customers.yaml', customersApiV1),
      text('events.yaml', eventsApiV1),
      text('common.yaml', commonV1),
      text('responses.yaml', responsesV1),
    ],
    after: () => [
      text('orders.yaml', ordersApiV2),
      text('billing.yaml', billingApiV2),
      text('customers.yaml', customersApiV2),
      text('events.yaml', eventsApiV2),
      text('common.yaml', commonV2),
      text('responses.yaml', responsesV2),
    ],
  },
  {
    id: 'multi-openapi-split',
    label: 'OpenAPI: one API split over files and folders',
    before: () => [
      text('api/openapi.yaml', rootV1),
      text('api/paths/pets.yaml', petsPathV1),
      text('api/paths/pet.yaml', petPathV1),
      text('api/schemas/pet.yaml', petSchemaV1),
      text('api/schemas/error.yaml', errorSchemaV1),
      text('api/schemas/money.yaml', moneySchemaV1),
      text('shared/schemas/address.yaml', addressSchemaV1),
    ],
    after: () => [
      text('api/openapi.yaml', rootV2),
      text('api/paths/pets.yaml', petsPathV2),
      text('api/paths/pet.yaml', petPathV2),
      text('api/schemas/pet.yaml', petSchemaV2),
      text('api/schemas/error.yaml', errorSchemaV2),
      text('api/schemas/money.yaml', moneySchemaV2),
      text('shared/schemas/address.yaml', addressSchemaV2),
    ],
  },
]

export const multiSet = (id: string): MultiSet | undefined => MULTI_SETS.find((s) => s.id === id)
