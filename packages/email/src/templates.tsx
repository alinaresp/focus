// Plantillas de los emails de cuenta. Todo texto viene de `messages.ts`; los datos de personas
// (nombres, workspaces) llegan como props y React los escapa.
import {
  Body,
  Button,
  Container,
  Head,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import type { ReactNode } from "react";
import { messages, PRODUCT_NAME } from "./messages";
import { palette, radius, spacing, typography } from "./palette";

const styles = {
  body: {
    backgroundColor: palette["--color-background"],
    color: palette["--color-foreground"],
    fontFamily: typography.family,
    fontSize: typography.body,
    lineHeight: typography.lineHeight,
    margin: 0,
    padding: `${spacing[8]} ${spacing[4]}`,
  },
  card: {
    backgroundColor: palette["--color-card"],
    border: `1px solid ${palette["--color-border"]}`,
    borderRadius: radius.surface,
    maxWidth: "520px",
    padding: spacing[6],
  },
  brand: {
    color: palette["--color-link"],
    fontSize: typography.title,
    fontWeight: 700,
    margin: `0 0 ${spacing[4]}`,
  },
  // Un nombre sin espacios no ensancha la tabla en una pantalla de 375 px: se parte donde haga falta.
  text: {
    fontSize: typography.body,
    margin: `0 0 ${spacing[4]}`,
    overflowWrap: "anywhere",
    wordBreak: "break-word",
  },
  button: {
    backgroundColor: palette["--color-primary"],
    borderRadius: radius.control,
    color: palette["--color-on-primary"],
    display: "inline-block",
    fontSize: typography.body,
    fontWeight: 700,
    // 16 px arriba y abajo más la línea de texto: más de 44 px de alto (DESIGN-SYSTEM §5).
    padding: `${spacing[4]} ${spacing[6]}`,
    textDecoration: "none",
  },
  small: {
    color: palette["--color-muted-foreground"],
    fontSize: typography.small,
    margin: `0 0 ${spacing[2]}`,
  },
  link: { color: palette["--color-link"], fontSize: typography.small, wordBreak: "break-all" },
  hr: { borderColor: palette["--color-border"], margin: `${spacing[6]} 0` },
} as const;

function Layout(props: { preview: string; action: string; url: string; children: ReactNode }) {
  return (
    <Html lang="es">
      <Head />
      <Body style={styles.body}>
        <Preview>{props.preview}</Preview>
        <Container style={styles.card}>
          <Text style={styles.brand}>{PRODUCT_NAME}</Text>
          {props.children}
          <Section style={{ margin: `${spacing[6]} 0` }}>
            <Button href={props.url} style={styles.button}>
              {props.action}
            </Button>
          </Section>
          <Text style={styles.small}>{messages.layout.linkFallback}</Text>
          <Link href={props.url} style={styles.link}>
            {props.url}
          </Link>
          <Hr style={styles.hr} />
          <Text style={styles.small}>{messages.layout.footer}</Text>
        </Container>
      </Body>
    </Html>
  );
}

export function VerifyEmail(props: { name: string; url: string }) {
  const m = messages.verifyEmail;
  return (
    <Layout preview={m.preview} action={m.action} url={props.url}>
      <Text style={styles.text}>{m.greeting(props.name)}</Text>
      <Text style={styles.text}>{m.body}</Text>
      <Text style={styles.small}>{m.otherBrowser}</Text>
    </Layout>
  );
}

export function ResetPassword(props: { name: string; url: string }) {
  const m = messages.resetPassword;
  return (
    <Layout preview={m.preview} action={m.action} url={props.url}>
      <Text style={styles.text}>{m.greeting(props.name)}</Text>
      <Text style={styles.text}>{m.body}</Text>
      <Text style={styles.small}>{m.ignore}</Text>
    </Layout>
  );
}

export type InvitationAccess = { kind: "role"; role: "admin" | "member" } | { kind: "guest" };

export function Invitation(props: {
  inviterName: string;
  workspaceName: string;
  access: InvitationAccess;
  expiresInDays: number;
  url: string;
}) {
  const m = messages.invitation;
  return (
    <Layout preview={m.preview(props.workspaceName)} action={m.action} url={props.url}>
      <Text style={styles.text}>{m.body(props.inviterName, props.workspaceName)}</Text>
      <Text style={styles.text}>
        {props.access.kind === "guest" ? m.asGuest : m.asRole[props.access.role]}
      </Text>
      <Text style={styles.small}>{m.expires(props.expiresInDays)}</Text>
    </Layout>
  );
}

export function OwnershipTransfer(props: {
  name: string;
  previousOwnerName: string;
  workspaceName: string;
  url: string;
}) {
  const m = messages.ownershipTransfer;
  return (
    <Layout preview={m.preview(props.workspaceName)} action={m.action} url={props.url}>
      <Text style={styles.text}>{m.greeting(props.name)}</Text>
      <Text style={styles.text}>{m.body(props.previousOwnerName, props.workspaceName)}</Text>
    </Layout>
  );
}
