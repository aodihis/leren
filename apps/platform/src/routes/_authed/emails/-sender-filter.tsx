import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "@leren/ui";
import { useEffect, useState } from "react";

import { api } from "../../../modules/api/api-client";
import { MAX_SENDER_ENTRIES, MAX_SENDER_LENGTH, SENDER_ENTRY } from "./-filters";

const SUGGESTION_DELAY_MS = 250;

interface SenderFilterProps {
  value: readonly string[];
  onChange: (value: string[]) => void;
}

/** Returns `value` after it has stopped changing for `delayMs`. */
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);

    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

/**
 * Loads the senders of the user's mail that contain `search`, domains first. The suggestions are
 * a convenience, so a failed request leaves none and the user can still type an entry.
 */
function useSenderSuggestions(search: string): string[] {
  const [suggestions, setSuggestions] = useState<string[]>([]);

  useEffect(() => {
    let current = true;

    async function load() {
      const response = await api.api.messages.senders.$get({ query: { q: search } });

      if (!current) {
        return;
      }

      if (!response.ok) {
        setSuggestions([]);

        return;
      }

      const { domains, addresses } = await response.json();

      if (current) {
        setSuggestions([...domains, ...addresses].map((suggestion) => suggestion.value));
      }
    }

    load().catch(() => setSuggestions([]));

    return () => {
      current = false;
    };
  }, [search]);

  return suggestions;
}

/**
 * Chooses the senders to filter by. The user searches the senders of their mail, or types an
 * address or `@domain`, which is offered once it has that shape. Several choices match any of them.
 * Selected senders stay known while the list shows only matches, so a selection survives typing.
 */
export function SenderFilter({ value, onChange }: SenderFilterProps) {
  const [query, setQuery] = useState("");
  const anchor = useComboboxAnchor();
  const search = query.trim().toLowerCase();
  const suggestions = useSenderSuggestions(useDebouncedValue(search, SUGGESTION_DELAY_MS));
  const typed = search.length <= MAX_SENDER_LENGTH && SENDER_ENTRY.test(search) ? [search] : [];
  const shown = [...new Set([...(search ? [] : value), ...typed, ...suggestions])];
  const items = [...new Set([...value, ...shown])];

  return (
    <Combobox
      multiple
      items={items}
      filteredItems={shown}
      filter={null}
      value={[...value]}
      onValueChange={(next) => onChange(next.slice(0, MAX_SENDER_ENTRIES))}
      inputValue={query}
      onInputValueChange={setQuery}
    >
      <ComboboxChips ref={anchor} className="w-full sm:min-w-64">
        <ComboboxValue>
          {(selected: string[]) => (
            <>
              {selected.map((entry) => (
                <ComboboxChip key={entry}>{entry}</ComboboxChip>
              ))}
              <ComboboxChipsInput
                aria-label="Sender"
                placeholder={selected.length > 0 ? "" : "Any sender"}
              />
            </>
          )}
        </ComboboxValue>
      </ComboboxChips>
      <ComboboxContent anchor={anchor}>
        <ComboboxEmpty>
          {search
            ? `No sender matches "${search}". Type a full address, or @domain for a whole domain.`
            : "No senders yet. Type an address, or @domain for a whole domain."}
        </ComboboxEmpty>
        <ComboboxList>
          {(entry: string) => (
            <ComboboxItem key={entry} value={entry}>
              {entry}
              {entry.startsWith("@") && <span className="text-ink-muted">Whole domain</span>}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
