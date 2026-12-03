import {
  Badge,
  Button,
  Input,
  NativeSelect,
  NativeSelectOption,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@leren/ui";
import { SlidersHorizontalIcon } from "lucide-react";

import { fromLocalInput, toLocalInput } from "../../../modules/list-filters/list-filters";
import { SELECT_FILTERS } from "./-filters";
import type { PlaybooksFilters } from "./-filters";

interface FiltersSheetProps {
  filters: PlaybooksFilters;
  activeCount: number;
  onChange: (filters: PlaybooksFilters) => void;
}

/**
 * A button that slides in a panel from the right with the filters that are not on the bar. The
 * button shows `activeCount`, the number of them that are active. Each change applies at once, and
 * the reset keeps the search and the sender, which stay on the bar.
 */
export function FiltersSheet({ filters, activeCount, onChange }: FiltersSheetProps) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline">
          <SlidersHorizontalIcon aria-hidden />
          Filters
          {activeCount > 0 && <Badge variant="secondary">{activeCount}</Badge>}
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>Narrow the list of playbooks.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 overflow-y-auto px-4">
          {SELECT_FILTERS.map((filter) => (
            <label
              key={filter.key}
              className="flex flex-col gap-1 text-sm [&_[data-slot=native-select-wrapper]]:w-full"
            >
              {filter.label}
              <NativeSelect
                value={filters[filter.key] ?? ""}
                onChange={(event) =>
                  onChange({
                    ...filters,
                    [filter.key]: filter.options.find(
                      (option) => option.value === event.target.value,
                    )?.value,
                  })
                }
              >
                <NativeSelectOption value="">All</NativeSelectOption>
                {filter.options.map((option) => (
                  <NativeSelectOption key={option.value} value={option.value}>
                    {option.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          ))}
          <label className="flex flex-col gap-1 text-sm">
            Period from
            <Input
              type="datetime-local"
              step={1}
              max={toLocalInput(filters.until)}
              value={toLocalInput(filters.since)}
              onChange={(event) =>
                onChange({ ...filters, since: fromLocalInput(event.target.value) })
              }
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Period until
            <Input
              type="datetime-local"
              step={1}
              min={toLocalInput(filters.since)}
              value={toLocalInput(filters.until)}
              onChange={(event) =>
                onChange({ ...filters, until: fromLocalInput(event.target.value) })
              }
            />
          </label>
        </div>
        <SheetFooter>
          <Button
            variant="outline"
            disabled={activeCount === 0}
            onClick={() => onChange({ q: filters.q, sender: filters.sender })}
          >
            Reset filters
          </Button>
          <SheetClose asChild>
            <Button>Done</Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
