"use client";
import { Tabs as Primitive } from "@base-ui/react/tabs";
import { cn } from "@/lib/utils";

export const Tabs = Primitive.Root;
export const TabsPanel = Primitive.Panel;
export function TabsList({ className, ...props }: Primitive.List.Props) {
  return (
    <Primitive.List
      className={cn("flex flex-wrap gap-1 rounded-lg bg-muted p-1", className)}
      {...props}
    />
  );
}
export function TabsTab({ className, ...props }: Primitive.Tab.Props) {
  return (
    <Primitive.Tab
      className={cn(
        "rounded-md px-3 py-2 text-sm focus-visible:outline-2 data-active:bg-background data-active:shadow-sm",
        className,
      )}
      {...props}
    />
  );
}
