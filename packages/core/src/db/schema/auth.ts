// Tablas de Better Auth (TRD §5), generadas con `bun run db:auth-schema` (README) desde
// `src/auth/auth.config.ts` y ajustadas a mano. Al regenerar, conserva estos ajustes:
// - ids UUID v7 que pone la base (`uuidv7()`, Postgres 18+);
// - `timestamptz` en todas las marcas de tiempo, y `now()` en lugar de `new Date()`;
// - los CHECK, el índice parcial de owner y la unicidad de membresía.
// Los tipos `Date` de estas columnas son la frontera con Better Auth (ESTANDARES §2).
import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { MEMBER_ROLES } from "../../auth/roles";

const id = () =>
  uuid("id")
    .default(sql`uuidv7()`)
    .primaryKey();
const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => sql`now()`)
    .notNull();
const roleList = (roles: readonly string[]) => sql.raw(roles.map((r) => `'${r}'`).join(", "));

export const user = pgTable(
  "user",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    image: text("image"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    // Solo minúsculas, dígitos y guion bajo: así la unicidad ya es insensible a mayúsculas
    // y no caben homógrafos Unicode (auth.handle-unique-case-insensitive).
    handle: text("handle").notNull().unique(),
    timezone: text("timezone").default("UTC").notNull(),
  },
  (table) => [
    check("user_handle_format", sql`${table.handle} ~ '^[a-z0-9_]{3,30}$'`),
    // Better Auth guarda el email en minúsculas; la base lo exige para que la unicidad y la
    // búsqueda por email (registro limitado, invitaciones) no dependan de mayúsculas.
    check("user_email_lowercase", sql`${table.email} = lower(${table.email})`),
  ],
);

export const session = pgTable(
  "session",
  {
    id: id(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    activeOrganizationId: uuid("active_organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    // Instante (reloj de la base) en que empezó la autenticación que abrió la sesión. El trigger
    // `session_after_password_change` rechaza la sesión si la contraseña cambió después.
    authenticatedAt: timestamp("authenticated_at", { withTimezone: true })
      .default(sql`clock_timestamp()`)
      .notNull(),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: id(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    // Hash de la prueba del alta (TRD D31) mientras la contraseña del alta no la haya confirmado
    // quien tiene el buzón. Sin caducidad: si se perdiera, la contraseña ajena sobreviviría.
    signupProofHash: text("signup_proof_hash"),
    // Lo fija el trigger `account_password_changed` cada vez que cambia `password`.
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true })
      .default(sql`clock_timestamp()`)
      .notNull(),
    updatedAt: updatedAt(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

/** El workspace. */
export const organization = pgTable(
  "organization",
  {
    id: id(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    logo: text("logo"),
    createdAt: createdAt(),
    metadata: text("metadata"),
    key: text("key").notNull().unique(),
    nextTaskNumber: integer("next_task_number").default(1).notNull(),
    settings: jsonb("settings"),
  },
  (table) => [
    check("organization_key_format", sql`${table.key} ~ '^[A-Z]{2,5}$'`),
    check("organization_next_task_number_positive", sql`${table.nextTaskNumber} >= 1`),
  ],
);

export const member = pgTable(
  "member",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").default("member").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("member_user_id_idx").on(table.userId),
    uniqueIndex("member_organization_user_unique").on(table.organizationId, table.userId),
    // Nunca dos owners en un workspace (TRD §5); que nunca haya cero lo garantizan los casos de uso.
    uniqueIndex("member_single_owner")
      .on(table.organizationId)
      .where(sql`${table.role} = 'owner'`),
    check("member_role_valid", sql`${table.role} IN (${roleList(MEMBER_ROLES)})`),
  ],
);

export const invitation = pgTable(
  "invitation",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    status: text("status").default("pending").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    inviterId: uuid("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** `{ resourceType, resourceId, level }`: solo en invitaciones de guest (DP-12). */
    grant: jsonb("grant"),
  },
  (table) => [
    index("invitation_organization_id_idx").on(table.organizationId),
    index("invitation_email_idx").on(table.email),
    check("invitation_email_lowercase", sql`${table.email} = lower(${table.email})`),
    // Por invitación nunca se entra como owner: la propiedad solo se transfiere.
    check(
      "invitation_role_valid",
      sql`${table.role} IS NULL OR ${table.role} IN ('admin', 'member', 'guest')`,
    ),
    check(
      "invitation_grant_only_guest",
      sql`${table.grant} IS NULL OR ${table.role} IS NOT DISTINCT FROM 'guest'`,
    ),
  ],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
  members: many(member),
  invitations: many(invitation),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, { fields: [session.userId], references: [user.id] }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, { fields: [account.userId], references: [user.id] }),
}));

export const organizationRelations = relations(organization, ({ many }) => ({
  members: many(member),
  invitations: many(invitation),
}));

export const memberRelations = relations(member, ({ one }) => ({
  organization: one(organization, {
    fields: [member.organizationId],
    references: [organization.id],
  }),
  user: one(user, { fields: [member.userId], references: [user.id] }),
}));

export const invitationRelations = relations(invitation, ({ one }) => ({
  organization: one(organization, {
    fields: [invitation.organizationId],
    references: [organization.id],
  }),
  user: one(user, { fields: [invitation.inviterId], references: [user.id] }),
}));
