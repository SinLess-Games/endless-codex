import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "./AdventureLibrary";
import { useAdventure } from "./AdventureContext";
import {
  itemCatalog,
  itemKeys,
  inventoryLocations,
  addStack,
  moveStack,
  splitStack,
  mergeStacks,
  inventoryWeight,
  gameplayToolsSchema,
  type ItemKey,
  type InventoryLocation,
  type GameplayTools,
} from "./gameplay-tools";

export function InventoryPreview() {
  const { tools, updateTools } = useAdventure();
  const [view, setView] = useState("grid");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("name");
  const [item, setItem] = useState<ItemKey>("lantern");
  const [quantity, setQuantity] = useState(1);
  const [selected, setSelected] = useState("");
  const [destination, setDestination] = useState<InventoryLocation>("pack");
  const [split, setSplit] = useState(1);
  const [merge, setMerge] = useState("");
  const [compare, setCompare] = useState<ItemKey>("cloak");
  const [message, setMessage] = useState("");
  const stack = tools.inventory.find((s) => s.id === selected);
  const rows = tools.inventory
    .filter(
      (s) =>
        itemCatalog[s.item].name.toLowerCase().includes(query.trim().toLowerCase()) &&
        (view !== "equipment" || s.location === "body" || s.location === "hand"),
    )
    .sort((a, b) =>
      sort === "weight"
        ? b.quantity * itemCatalog[b.item].weight - a.quantity * itemCatalog[a.item].weight
        : itemCatalog[a.item].name.localeCompare(itemCatalog[b.item].name),
    );
  function apply(fn: (s: GameplayTools) => GameplayTools) {
    try {
      const next = fn(tools);
      updateTools(() => next);
      setMessage("Preview inventory updated.");
    } catch {
      setMessage("Inventory change rejected. Check quantities, capacity or slot compatibility.");
    }
  }
  return (
    <div className="grid min-w-0 gap-3">
      <p>
        Temporary campaign inventory sandbox, not a character's actual possessions. Example weight
        units and currency have no rules meaning.
      </p>
      <Field label="Inventory view">
        <select className="shell-select" value={view} onChange={(e) => setView(e.target.value)}>
          {["grid", "list", "equipment"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <Field label="Search inventory">
        <Input value={query} onChange={(e) => setQuery(e.target.value)} />
      </Field>
      <Field label="Inventory sort">
        <select className="shell-select" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="name">Name</option>
          <option value="weight">Stack weight</option>
        </select>
      </Field>
      <p>
        Stacks: {tools.inventory.length}/40 · Example weight: {inventoryWeight(tools)} · Preview
        currency: {tools.currency}
      </p>
      <Field label="Preview currency">
        <Input
          type="number"
          min={0}
          max={99999}
          value={tools.currency}
          onChange={(e) => {
            const value = Number(e.target.value);
            if (Number.isInteger(value) && value >= 0 && value <= 99999)
              apply((s) => gameplayToolsSchema.parse({ ...s, currency: value }));
          }}
        />
      </Field>
      <div className="grid gap-2 rounded-md border p-2">
        <Field label="Example item">
          <select
            className="shell-select"
            value={item}
            onChange={(e) => {
              const key = itemKeys.find((k) => k === e.currentTarget.value);
              if (key) setItem(key);
            }}
          >
            {itemKeys.map((k) => (
              <option key={k} value={k}>
                {itemCatalog[k].name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Stack quantity">
          <Input
            type="number"
            min={1}
            max={99}
            value={quantity}
            onChange={(e) => setQuantity(Number(e.target.value))}
          />
        </Field>
        <Button
          disabled={
            tools.inventory.length >= 40 ||
            !Number.isInteger(quantity) ||
            quantity < 1 ||
            quantity > 99
          }
          onClick={() => apply((s) => addStack(s, crypto.randomUUID(), item, quantity))}
        >
          Add example item
        </Button>
      </div>
      {view === "equipment" && (
        <div className="grid gap-1">
          {(["hand", "body"] as const).map((slot) => {
            const equipped = tools.inventory.find((s) => s.location === slot);
            return (
              <p key={slot}>
                {slot}: {equipped ? itemCatalog[equipped.item].name : "Empty"}
              </p>
            );
          })}
        </div>
      )}
      <div
        className={
          view === "grid"
            ? "grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2"
            : "grid gap-2"
        }
      >
        {rows.map((s) => (
          <Button
            key={s.id}
            variant={selected === s.id ? "secondary" : "outline"}
            aria-pressed={selected === s.id}
            className="gameplay-item h-auto whitespace-normal p-2 text-start"
            onClick={() => {
              setSelected(s.id);
              setDestination(s.location);
              setMerge("");
            }}
          >
            <span>
              {itemCatalog[s.item].name} ×{s.quantity} · {s.location}
            </span>
          </Button>
        ))}
      </div>
      {!rows.length && <p>No matching example stacks.</p>}
      {stack && (
        <section
          className="grid min-w-0 gap-2 rounded-md border p-2"
          aria-label="Selected inventory stack"
        >
          <h4 className="font-semibold">{itemCatalog[stack.item].name}</h4>
          <p>{itemCatalog[stack.item].description}</p>
          <Field label="Move destination">
            <select
              className="shell-select"
              value={destination}
              onChange={(e) => setDestination(e.target.value as InventoryLocation)}
            >
              {inventoryLocations.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </Field>
          <Button onClick={() => apply((s) => moveStack(s, stack.id, destination))}>
            Move stack
          </Button>
          <Field label="Split quantity">
            <Input
              type="number"
              min={1}
              max={Math.max(1, stack.quantity - 1)}
              value={split}
              onChange={(e) => setSplit(Number(e.target.value))}
            />
          </Field>
          <Button
            disabled={
              !Number.isInteger(split) ||
              split < 1 ||
              split >= stack.quantity ||
              tools.inventory.length >= 40
            }
            onClick={() => apply((s) => splitStack(s, stack.id, crypto.randomUUID(), split))}
          >
            Split stack
          </Button>
          <Field label="Merge destination">
            <select
              className="shell-select"
              value={merge}
              onChange={(e) => setMerge(e.target.value)}
            >
              <option value="">Choose compatible stack</option>
              {tools.inventory
                .filter(
                  (s) =>
                    s.id !== stack.id &&
                    s.item === stack.item &&
                    s.location === stack.location &&
                    s.quantity + stack.quantity <= 99,
                )
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {itemCatalog[s.item].name} ×{s.quantity}
                  </option>
                ))}
            </select>
          </Field>
          <Button
            disabled={!merge}
            onClick={() => {
              apply((s) => mergeStacks(s, stack.id, merge));
              setSelected(merge);
              setMerge("");
            }}
          >
            Merge stacks
          </Button>
          <Field label="Compare with">
            <select
              className="shell-select"
              value={compare}
              onChange={(e) => setCompare(e.target.value as ItemKey)}
            >
              {itemKeys.map((k) => (
                <option key={k} value={k}>
                  {itemCatalog[k].name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            {[stack.item, compare].map((k, i) => (
              <div className="rounded border p-2" key={i}>
                <strong>{itemCatalog[k].name}</strong>
                <p>
                  Weight {itemCatalog[k].weight} · {itemCatalog[k].category} · {itemCatalog[k].slot}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
      <p role="status">{message}</p>
      <p>
        Pack, shared party storage and example container are logical locations. Real ownership,
        per-character equipment, capacity rules and currency transactions require domain services.
      </p>
    </div>
  );
}
