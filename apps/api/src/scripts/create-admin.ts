import { parseArgs } from "node:util";

import { createDb } from "@leren/db";
import { z } from "zod";

import { createAdmin } from "../modules/auth/service";

const USAGE = "Usage: pnpm admin:create <email> [--first-name <name>] [--last-name <name>]";

/**
 * Creates the first backoffice admin, or makes an existing user an admin. It is the only way to
 * grant the admin role (decision 0076), and it reads `DATABASE_URL` from the environment.
 */
async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      "first-name": { type: "string" },
      "last-name": { type: "string" },
    },
  });

  const email = z.email().safeParse(positionals[0]?.trim());

  if (positionals.length !== 1 || !email.success) {
    console.error(USAGE);

    return 1;
  }

  const url = process.env.DATABASE_URL;

  if (!url) {
    console.error("DATABASE_URL is not set");

    return 1;
  }

  const db = createDb(url);

  try {
    const result = await createAdmin(db, {
      email: email.data,
      firstName: values["first-name"],
      lastName: values["last-name"],
    });

    const messages = {
      created: `Created the admin ${email.data}.`,
      promoted: `Made ${email.data} an admin.`,
      unchanged: `${email.data} is already an admin. Nothing changed.`,
    };

    console.log(messages[result.outcome]);

    return 0;
  } finally {
    await db.$client.end();
  }
}

process.exitCode = await main();
