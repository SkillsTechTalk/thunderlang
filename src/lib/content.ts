/** Shared, illustrative content. All ThunderLang code here is DRAFT syntax. */

/** The canonical CreateInvoice mission, the shared reference example. */
export const heroExample = `Mission: Create invoice

Goal: Generate an invoice from approved orders

Why: Customers need accurate invoices that are auditable and never duplicated.

Needs Customer and ApprovedOrders

Receive a Customer, orders as a List<Order>, and an IdempotencyKey

Give an Invoice

Guarantee invoice.total is never negative
Guarantee duplicate invoices are not created
Guarantee every invoice is auditable

Never create invoice for unapproved order
Never expose payment token in logs

Target:
  TypeScript
  DotNet
  OpenAPI
  Tests
  Markdown
  Mermaid

Verify:
  unit tests
  duplicate prevention test
  audit trail test
  security scan
`;

/** A compact mission for tighter spaces. */
export const heroExampleShort = `Mission: Create invoice

Goal: Generate an invoice from approved orders

Guarantee invoice.total is never negative
Guarantee duplicate invoices are not created
Guarantee every invoice is auditable

Never create invoice for unapproved order
Never expose payment token in logs

Target:
  TypeScript
  DotNet
  Tests
`;

/** CreateInvoice with ThunderLens notes, for the playground default. */
export const createInvoiceWithNotes = `Mission: Create invoice

Note pm:
  One placed order should become one invoice, even if checkout retries.

Note beginner:
  This mission is about safe invoice creation, not charging the card.

Goal: Generate an invoice from approved orders

Why: Customers need accurate invoices that are auditable and never duplicated.

Receive:
  a Customer
  orders as a List<Order>
  an IdempotencyKey
    Note beginner:
      A retry key. The same key returns the same invoice instead of creating another.
    Note qa:
      Send the same order twice with the same idempotency key and expect one invoice.

Give an Invoice

Guarantee invoice.total is never negative
Guarantee duplicate invoices are not created
Guarantee every invoice is auditable

Guarantee duplicate invoices are not created
  because duplicate billing damages customer trust
  Note risk:
    Duplicate billing creates refunds, support tickets, finance cleanup, and lost trust.
  Checked by duplicate prevention test

Never create invoice for unapproved order
Never expose payment token in logs

Never expose payment token in logs
  Note security:
    Payment tokens must not appear in logs, events, debug output, proof, or AI context.
  Checked by security scan

Target:
  TypeScript
  DotNet
  Tests

Verify:
  unit tests
  duplicate prevention test
  audit trail test
  security scan
`;

/** A complete ResetPassword mission (all layers combined) for the playground. */
export const resetPasswordFull = `Mission: Reset password

Goal: Let a user securely reset their password

Why: A weak reset flow is a common path to account takeover.

Receive an Email, token as a ResetToken, and new password as a Secret

Give result as a PasswordResetResult

Guarantee token expires after 15 minutes
Guarantee token can only be used once
Guarantee password is never logged

Never log newPassword
Never return token to client

Target:
  DotNet
  Tests

Verify:
  test token expiration
  test one time use
  test password hash stored
`;

/* --------------------------------------------------------------------------
 * Three syntax layers, shown on the ResetPassword mission.
 * -------------------------------------------------------------------------- */

export const layerHuman = `Mission: Reset password

Goal: Let a user securely reset their password

Requires:
  verified email
  reset token

Guarantee token expires after 15 minutes
Guarantee token can only be used once
Guarantee password is never logged
`;

export const layerTyped = `Mission: Reset password

Receive an Email, token as a ResetToken, and new password as a Secret

Give result as a PasswordResetResult

Constraints:
  token.ttl <= 15 minutes
  password.minLength >= 12

Never log(newPassword)
Never return token
`;

export const layerExecutable = `Mission: Reset password

Target:
  DotNet

Style:
  ASP.NET Core
  EntityFramework
  BCrypt

Verify:
  test token expiration
  test one time use
  test password hash stored
  test raw password not logged
`;

/* --------------------------------------------------------------------------
 * Architecture-, API-, and event-level intent.
 * -------------------------------------------------------------------------- */

export const architectureExample = `service BillingService

owns
  Invoice
  PaymentAttempt

consumes
  OrderApproved

publishes
  InvoiceCreated

database
  Postgres

owner
  Finance Platform Team
`;

export const apiExample = `api CreateInvoice

method
  POST

path
  /invoices

requires
  authenticated user
  permission invoice:create

input
  CreateInvoiceRequest

output
  InvoiceResponse

errors
  400 InvalidOrder
  401 Unauthorized
  409 DuplicateInvoice
`;

export const eventExample = `event InvoiceCreated

publishedBy
  BillingService

consumedBy
  NotificationService
  ReportingService

payload
  invoiceId: InvoiceId
  customerId: CustomerId
  total: Money

guarantees
  event is idempotent
  event contains no payment secrets
`;

export const testExample = `test DuplicateInvoicePrevention

given
  approved order already invoiced

when
  CreateInvoice runs again

then
  no duplicate invoice is created
  existing invoice is returned
`;

/* -------------------------------------------------------------------------- */

export type Principle = { title: string; body: string };

export const principles: Principle[] = [
  {
    title: "Intent-first",
    body: "Code begins with what the software should accomplish, not with the implementation.",
  },
  {
    title: "Reads like structured pseudocode",
    body: "A senior engineer, architect, product manager, or AI agent should understand the file on first read.",
  },
  {
    title: "Contracts by default",
    body: "Every mission can declare its requirements, guarantees, constraints, and forbidden behavior.",
  },
  {
    title: "AI-assisted but deterministic",
    body: "AI may help generate implementation, tests, docs, and explanations, but the build stays reproducible.",
  },
  {
    title: "Multi-target",
    body: "One mission can target TypeScript, Python, .NET, Java, Go, or Rust through adapters.",
  },
  {
    title: "Verification-first",
    body: "A mission is not complete because code exists. It is complete when its guarantees are tested.",
  },
  {
    title: "Architecture-aware",
    body: "Thunder understands services, APIs, events, databases, dependencies, ownership, and boundaries.",
  },
  {
    title: "Repository-aware",
    body: "Thunder maps missions to real repo files, services, tests, docs, and ownership.",
  },
  {
    title: "Human + AI collaboration",
    body: "Thunder gives humans a clear way to express judgment and gives AI a structured way to help.",
  },
  {
    title: "Proof-producing",
    body: "Every completed mission can produce proof: tests, reports, docs, an implementation trace, and a verification summary.",
  },
];

export type EcosystemItem = {
  name: string;
  role: string;
  detail: string;
};

export const ecosystem: EcosystemItem[] = [
  {
    name: "ThunderLang",
    role: "Define what software should do",
    detail:
      "The intent-oriented language at the center: a clear, structured statement of goals, constraints, and guarantees.",
  },
  {
    name: "OpenThunder",
    role: "Build and check changes against intent",
    detail:
      "The developer environment that consumes ThunderLang contracts alongside repository checks. Keep test results, unresolved claims, and implementation evidence visible.",
  },
  {
    name: "Repo Mastery",
    role: "Build understanding of the mission",
    detail:
      "Turns missions into learning paths, quizzes, and reality checks so engineers truly understand the code they own.",
  },
  {
    name: "SkillsTech Talk",
    role: "Explain and defend it",
    detail:
      "Turns missions into drills for articulating and defending the design decisions behind the software you own.",
  },
  {
    name: "SkillsTech Certified",
    role: "A proposed path to demonstrate understanding",
    detail:
      "A path to demonstrate real, verifiable command of Intent-Oriented Programming and the intent behind a codebase.",
  },
];

export type NotItem = { label: string; body: string };

export const whatIntentIsNot: NotItem[] = [
  {
    label: "Not an AI wrapper",
    body: "Thunder is a language with its own model of intent, contracts, and verification, and a real compiler, not a thin shell over a chat API.",
  },
  {
    label: "Not a prompt format only",
    body: "Prompts are one way to draft a rule, but Thunder is structured, reviewable, and executable, not a paragraph of instructions.",
  },
  {
    label: "Not a no-code app builder",
    body: "Product people can read rules in Thunder and propose changes. Engineers keep the code, the review, and the final say; nothing hides the system from the people who own it.",
  },
  {
    label: "Not a replacement for every language",
    body: "Thunder sits above Python, TypeScript, .NET, Java, Go, and Rust as a layer for reading, intent, and verification. It reads and targets them; it does not erase them.",
  },
  {
    label: "Not magic",
    body: "There is no hidden trick. Thunder makes goals and guarantees explicit so tools can help you keep them.",
  },
  {
    label: "Not production-ready yet",
    body: "Not until the compiler, runtime, tests, and verification engine prove it. And it makes no claim to outperform the languages it targets today.",
  },
];
