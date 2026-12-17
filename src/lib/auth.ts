import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";

import { authenticateCsAgent, csFlagsFromRoles, type CsRole } from "@/lib/cs/agents";
import { authenticateDriver } from "@/lib/dispatch/drivers";
import { getNextAuthSecret } from "@/lib/runtime-security";
import { getStoreAdminEnvIdentity, verifyStoreAdminLogin } from "@/lib/store-admin-auth";

const { username: storeAdminUser, email: adminEmail } = getStoreAdminEnvIdentity();

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
  },
  secret: getNextAuthSecret(),
  pages: {
    signIn: "/admin/login",
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.driverId = user.driverId;
        token.csAgentId = user.csAgentId;
        token.csIsSupervisor = user.csIsSupervisor;
        token.csRole = user.csRole;
        token.csRoles = user.csRoles;
        token.csIsAdmin = user.csIsAdmin;
        token.csIsTransfers = user.csIsTransfers;
        token.csCanAccessTransfers = user.csCanAccessTransfers;
      }

      // Legacy store-admin JWTs may omit role; middleware/API require role === "admin".
      if (!token.role && !token.driverId && !token.csAgentId) {
        token.role = "admin";
      }

      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub || session.user.id;
        session.user.role = (token.role as "admin" | "driver" | "cs") || "admin";
        session.user.driverId = token.driverId as number | undefined;
        session.user.csAgentId = token.csAgentId as number | undefined;
        session.user.csIsSupervisor = Boolean(token.csIsSupervisor);
        session.user.csRole = (token.csRole as CsRole | undefined) || undefined;
        session.user.csRoles = (token.csRoles as CsRole[] | undefined) || undefined;
        session.user.csIsAdmin = Boolean(token.csIsAdmin);
        session.user.csIsTransfers = Boolean(token.csIsTransfers);
        session.user.csCanAccessTransfers = Boolean(token.csCanAccessTransfers);
      }

      return session;
    },
  },
  providers: [
    CredentialsProvider({
      id: "admin-credentials",
      name: "Admin credentials",
      credentials: {
        email: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }

        const ok = await verifyStoreAdminLogin(credentials.email, credentials.password);
        if (!ok) {
          return null;
        }

        return {
          id: "sokany-admin",
          email: storeAdminUser === "mm" ? "mm@local" : adminEmail,
          name: "أدمن",
          role: "admin" as const,
        };
      },
    }),
    CredentialsProvider({
      id: "driver-credentials",
      name: "Driver credentials",
      credentials: {
        phone: { label: "Phone", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.phone || !credentials?.password) {
          return null;
        }

        const driver = await authenticateDriver(credentials.phone, credentials.password);

        if (!driver) {
          return null;
        }

        return {
          id: `driver-${driver.id}`,
          email: driver.email || undefined,
          name: driver.name,
          role: "driver" as const,
          driverId: driver.id,
        };
      },
    }),
    CredentialsProvider({
      id: "cs-credentials",
      name: "CS credentials",
      credentials: {
        email: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }

        const agent = await authenticateCsAgent(credentials.email, credentials.password);
        if (!agent) {
          return null;
        }

        const flags = csFlagsFromRoles((agent.roles as CsRole[] | undefined) || [agent.role as CsRole]);
        return {
          id: `cs-${agent.id}`,
          email: agent.email,
          name: agent.name,
          role: "cs" as const,
          csAgentId: agent.id,
          csIsSupervisor: flags.isSupervisor,
          csRole: flags.role,
          csRoles: flags.roles,
          csIsAdmin: flags.isAdmin,
          csIsTransfers: flags.isTransfers,
          csCanAccessTransfers: flags.canAccessTransfers,
        };
      },
    }),
  ],
};
