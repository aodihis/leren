import { TabsList, TabsTrigger } from "@leren/ui";

interface PageTabsListProps<Value extends string> {
  tabs: readonly { value: Value; label: string }[];
}

/**
 * The underlined tabs under the title of a page header, used inside a `Tabs` element. The triggers
 * fill the header width and mark the active tab with the brand colour.
 */
export function PageTabsList<Value extends string>({ tabs }: PageTabsListProps<Value>) {
  return (
    <TabsList
      variant="line"
      className="group-data-[orientation=horizontal]/tabs:h-auto w-full justify-start gap-6 p-0"
    >
      {tabs.map(({ value, label }) => (
        <TabsTrigger
          key={value}
          value={value}
          className="group-data-[orientation=horizontal]/tabs:after:bottom-0 h-auto flex-none rounded-none px-1 py-3 text-base after:bg-brand"
        >
          {label}
        </TabsTrigger>
      ))}
    </TabsList>
  );
}
