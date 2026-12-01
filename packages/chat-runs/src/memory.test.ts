import { createMemoryResumableStreamStore } from "@anvia/server";

import { describeChatRunRegistryContract, describeResumableStreamStoreContract } from "./contract";
import { createMemoryChatRunRegistry } from "./memory-registry";

describeChatRunRegistryContract("Memory", createMemoryChatRunRegistry);

describeResumableStreamStoreContract("Anvia memory", () => createMemoryResumableStreamStore());
