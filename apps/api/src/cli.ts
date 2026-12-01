import { parseArgs } from "node:util";

import { createDb } from "@leren/db";
import type { Db } from "@leren/db";
import { z } from "zod";

import { createAdmin, grantAdmin } from "./modules/auth/service";

const USAGE = `Usage: leren <command> [options]

Commands:
  admin create <email> [--first-name <name>] [--last-name <name>]
      Makes <email> a backoffice admin, and creates the user when it does not exist.
      The names apply only to a new user.
  admin grant <email>
      Makes an existing user a backoffice admin. Fails when no user has <email>.

Locally: pnpm cli <command>. In the production image: node dist/cli.js <command>.`;

/** An error the operator can fix, printed without a stack trace. */
class UsageError extends Error {}

type Options = { "first-name"?: string | undefined; "last-name"?: string | undefined };

function hasNames(options: Options): boolean {
  return options["first-name"] !== undefined || options["last-name"] !== undefined;
}

type Command = (db: Db, email: string, options: Options) => Promise<string>;

const COMMANDS: Record<string, Command> = {
  "admin create": async (db, email, options) => {
    const result = await createAdmin(db, {
      email,
      firstName: options["first-name"],
      lastName: options["last-name"],
    });

    const messages = {
      created: `Created the admin ${email}.`,
      promoted: `Made ${email} an admin.`,
      unchanged: `${email} is already an admin. Nothing changed.`,
    };

    const namesIgnored = result.outcome !== "created" && hasNames(options);

    return namesIgnored
      ? `${messages[result.outcome]} The user already existed, so the names were not changed.`
      : messages[result.outcome];
  },
  "admin grant": async (db, email, options) => {
    if (hasNames(options)) {
      throw new UsageError(`"admin grant" does not take --first-name or --last-name.\n\n${USAGE}`);
    }

    const result = await grantAdmin(db, email);

    if (!result) {
      throw new UsageError(`No user has the email ${email}. Use "admin create" to create one.`);
    }

    return result.outcome === "unchanged"
      ? `${email} is already an admin. Nothing changed.`
      : `Made ${email} an admin.`;
  },
};

/**
 * The operator command line, built next to the API as `dist/cli.js` so the production image can run
 * it. It needs only `DATABASE_URL`. Granting the admin role happens only here (decision 0076).
 */
async function main(argv: string[]): Promise<number> {
  let parsed;

  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        "first-name": { type: "string" },
        "last-name": { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);

    return 1;
  }

  const { positionals, values } = parsed;

  const [group, action, rawEmail, ...rest] = positionals;
  const command = COMMANDS[`${group} ${action}`];
  const email = z.email().safeParse(rawEmail?.trim());

  if (values.help || !command || !email.success || rest.length > 0) {
    console.error(USAGE);

    return values.help ? 0 : 1;
  }

  const url = process.env.DATABASE_URL;

  if (!url) {
    console.error("DATABASE_URL is not set");

    return 1;
  }

  const db = createDb(url);

  try {
    console.log(await command(db, email.data, values));

    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(error.message);

      return 1;
    }

    throw error;
  } finally {
    await db.$client.end();
  }
}

process.exitCode = await main(process.argv.slice(2));
