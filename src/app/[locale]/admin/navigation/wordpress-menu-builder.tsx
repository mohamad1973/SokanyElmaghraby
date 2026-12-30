"use client";

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import type { CategoryMenuSelectionNode } from "@/lib/types";

import { PRESET_CATEGORY_ICONS } from "./category-menu-editor";

const INDENT = 24;

type CustomMenuItemView = {
  id: number;
  displayId: number;
  title: string;
  href: string;
  parentId: number;
  sortOrder: number;
  iconUrl: string | null;
};

type WordpressMenuBuilderProps = {
  flatCategories: CategoryMenuSelectionNode[];
  customItems: CustomMenuItemView[];
  disabled?: boolean;
  statusError?: string;
};

type FlatMenuItem = {
  id: number;
  slug: string;
  title: string;
  href: string;
  count: number;
  iconUrl?: string;
  menuTitle: string | null;
  parentId: number;
  depth: number;
  sortOrder: number;
  kind: "category" | "custom";
};

function buildFlatFromMenu(
  flatCategories: CategoryMenuSelectionNode[],
  customItems: CustomMenuItemView[],
): FlatMenuItem[] {
  const categoryItems: FlatMenuItem[] = flatCategories
    .filter((item) => item.showInMenu)
    .map((item) => ({
      id: item.id,
      slug: item.slug,
      title: item.title,
      href: item.href,
      count: item.count,
      iconUrl: item.iconUrl,
      menuTitle: item.menuTitle ?? null,
      parentId: item.parent,
      depth: 0,
      sortOrder: item.sortOrder,
      kind: "category" as const,
    }));

  const customFlat: FlatMenuItem[] = customItems.map((item) => ({
    id: item.displayId,
    slug: `custom-${item.id}`,
    title: item.title,
    href: item.href,
    count: 0,
    iconUrl: item.iconUrl || undefined,
    menuTitle: item.title,
    parentId: item.parentId,
    depth: 0,
    sortOrder: item.sortOrder,
    kind: "custom" as const,
  }));

  const inMenu = [...categoryItems, ...customFlat];
  const ids = new Set(inMenu.map((item) => item.id));

  function childrenOf(parentId: number, depth: number): FlatMenuItem[] {
    return inMenu
      .filter((item) => {
        const effectiveParent = ids.has(item.parentId) ? item.parentId : 0;
        return effectiveParent === parentId;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, "ar"))
      .flatMap((item) => {
        const node: FlatMenuItem = {
          ...item,
          parentId,
          depth,
        };
        return [node, ...childrenOf(item.id, depth + 1)];
      });
  }

  return childrenOf(0, 0);
}

function getDragDepth(offset: number, indentationWidth: number) {
  return Math.round(offset / indentationWidth);
}

function getMaxDepth({ previousItem }: { previousItem: FlatMenuItem | undefined }) {
  return previousItem ? previousItem.depth + 1 : 0;
}

function getMinDepth({ nextItem }: { nextItem: FlatMenuItem | undefined }) {
  return nextItem ? nextItem.depth : 0;
}

function getProjection(
  items: FlatMenuItem[],
  activeId: number,
  overId: number,
  dragOffset: number,
  indentationWidth: number,
) {
  const overItemIndex = items.findIndex((item) => item.id === overId);
  const activeItemIndex = items.findIndex((item) => item.id === activeId);
  if (overItemIndex < 0 || activeItemIndex < 0) {
    return null;
  }

  const activeItem = items[activeItemIndex];
  const newItems = arrayMove(items, activeItemIndex, overItemIndex);
  const previousItem = newItems[overItemIndex - 1];
  const nextItem = newItems[overItemIndex + 1];
  const dragDepth = getDragDepth(dragOffset, indentationWidth);
  const projectedDepth = activeItem.depth + dragDepth;
  const maxDepth = getMaxDepth({ previousItem });
  const minDepth = getMinDepth({ nextItem });
  let depth = projectedDepth;
  if (depth >= maxDepth) {
    depth = maxDepth;
  }
  if (depth < minDepth) {
    depth = minDepth;
  }

  function getParentId() {
    if (depth === 0 || !previousItem) {
      return 0;
    }
    if (depth === previousItem.depth) {
      return previousItem.parentId;
    }
    if (depth > previousItem.depth) {
      return previousItem.id;
    }

    const newParent = newItems
      .slice(0, overItemIndex)
      .reverse()
      .find((item) => item.depth === depth)?.parentId;

    return newParent ?? 0;
  }

  return { depth, maxDepth, minDepth, parentId: getParentId() };
}

function getSubtreeIndexes(items: FlatMenuItem[], index: number): number[] {
  const depth = items[index]?.depth ?? 0;
  const indexes = [index];
  for (let i = index + 1; i < items.length; i++) {
    if (items[i].depth <= depth) {
      break;
    }
    indexes.push(i);
  }
  return indexes;
}

function assignSortOrders(items: FlatMenuItem[]): FlatMenuItem[] {
  const counters = new Map<number, number>();
  return items.map((item) => {
    const next = (counters.get(item.parentId) ?? 0) + 10;
    counters.set(item.parentId, next);
    return { ...item, sortOrder: next };
  });
}

function SortableMenuRow({
  item,
  projectedDepth,
  expanded,
  disabled,
  isSaving,
  titleDraft,
  hrefDraft,
  onToggleExpand,
  onTitleDraftChange,
  onHrefDraftChange,
  onSaveTitle,
  onSaveHref,
  onSetIcon,
  onUploadIcon,
  onRemove,
}: {
  item: FlatMenuItem;
  projectedDepth?: number;
  expanded: boolean;
  disabled: boolean;
  isSaving: boolean;
  titleDraft: string;
  hrefDraft: string;
  onToggleExpand: () => void;
  onTitleDraftChange: (value: string) => void;
  onHrefDraftChange: (value: string) => void;
  onSaveTitle: () => void;
  onSaveHref: () => void;
  onSetIcon: (url: string | null, clear?: boolean) => void;
  onUploadIcon: (file: File | null) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });
  const depth = projectedDepth ?? item.depth;
  const displayName = item.menuTitle?.trim() || item.title;

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        marginInlineStart: depth * INDENT,
        opacity: isDragging ? 0.4 : 1,
      }}
      className="rounded border border-brand-gray bg-zinc-50"
    >
      <div className="flex items-center justify-between gap-2 px-2 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            className="cursor-grab touch-none rounded border border-brand-gray bg-white px-2 py-1 text-xs text-zinc-500 active:cursor-grabbing"
            aria-label="اسحب لإعادة الترتيب"
            {...attributes}
            {...listeners}
          >
            ⋮⋮
          </button>
          {item.iconUrl ? (
            <span className="relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded bg-white ring-1 ring-brand-gray">
              <Image src={item.iconUrl} alt="" width={20} height={20} unoptimized />
            </span>
          ) : null}
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-brand-navy">{displayName}</p>
            {depth > 0 ? <p className="text-[11px] text-zinc-500">عنصر فرعي</p> : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded bg-white px-2 py-0.5 text-[11px] font-bold text-zinc-500 ring-1 ring-brand-gray">
            {item.kind === "custom" ? (item.href ? "رابط" : "مجموعة") : "تصنيف"}
          </span>
          <button
            type="button"
            onClick={onToggleExpand}
            className="rounded border border-brand-gray bg-white px-2 py-1 text-xs text-brand-navy"
            aria-expanded={expanded}
          >
            {expanded ? "▴" : "▾"}
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="space-y-3 border-t border-brand-gray bg-white px-3 py-3">
          {item.kind === "category" ? (
            <p className="text-xs text-zinc-500">
              اسم ووردبريس: <span className="font-bold text-brand-navy">{item.title}</span>
            </p>
          ) : (
            <p className="text-xs text-zinc-500">منيو مخصصة من الداشبورد</p>
          )}

          <label className="grid gap-1 text-xs font-bold text-brand-navy">
            اسم العرض في الموقع
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={titleDraft}
                disabled={disabled || isSaving}
                onChange={(event) => onTitleDraftChange(event.target.value)}
                placeholder={item.title}
                className="min-w-[200px] flex-1 rounded border border-zinc-400 px-2 py-1.5 text-sm"
              />
              <button
                type="button"
                disabled={disabled || isSaving}
                onClick={onSaveTitle}
                className="rounded bg-brand-gold px-3 py-1.5 text-xs font-bold text-black disabled:opacity-50"
              >
                حفظ الاسم
              </button>
            </div>
          </label>

          {item.kind === "custom" ? (
            <label className="grid gap-1 text-xs font-bold text-brand-navy">
              الرابط
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={hrefDraft}
                  disabled={disabled || isSaving}
                  onChange={(event) => onHrefDraftChange(event.target.value)}
                  placeholder="/Groupbuying أو https://..."
                  className="min-w-[200px] flex-1 rounded border border-zinc-400 px-2 py-1.5 text-sm"
                />
                <button
                  type="button"
                  disabled={disabled || isSaving}
                  onClick={onSaveHref}
                  className="rounded bg-brand-gold px-3 py-1.5 text-xs font-bold text-black disabled:opacity-50"
                >
                  حفظ الرابط
                </button>
              </div>
            </label>
          ) : null}

          {item.href ? (
            <div className="flex flex-wrap gap-2">
              <Link
                href={item.href}
                className="rounded border border-brand-gray bg-zinc-50 px-2.5 py-1 text-xs font-bold text-brand-navy"
              >
                عرض في المتجر
              </Link>
            </div>
          ) : null}

          <div className="grid gap-2">
            <p className="text-xs font-bold text-brand-navy">أيقونة المنيو</p>
            <div className="flex flex-wrap items-center gap-2">
              {item.iconUrl ? (
                <span className="relative inline-flex h-9 w-9 items-center justify-center rounded bg-zinc-50 ring-1 ring-brand-gray">
                  <Image src={item.iconUrl} alt="" width={24} height={24} unoptimized />
                </span>
              ) : (
                <span className="text-xs text-zinc-500">لا توجد أيقونة</span>
              )}
              <label className="cursor-pointer rounded border border-brand-gray bg-zinc-50 px-2.5 py-1 text-xs font-bold">
                رفع أيقونة
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                  disabled={disabled || isSaving}
                  onChange={(event) => onUploadIcon(event.target.files?.[0] || null)}
                />
              </label>
              {item.iconUrl ? (
                <button
                  type="button"
                  disabled={disabled || isSaving}
                  onClick={() => onSetIcon(null, true)}
                  className="text-xs font-bold text-[#b32d2e]"
                >
                  مسح الأيقونة
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_CATEGORY_ICONS.map((icon) => (
                <button
                  key={icon.key}
                  type="button"
                  title={icon.label}
                  disabled={disabled || isSaving}
                  onClick={() => onSetIcon(icon.url)}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded bg-zinc-50 ring-1 transition disabled:opacity-50 ${
                    item.iconUrl === icon.url ? "ring-brand-gold" : "ring-brand-gray"
                  }`}
                >
                  <Image src={icon.url} alt={icon.label} width={20} height={20} unoptimized />
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={disabled || isSaving}
            onClick={onRemove}
            className="text-xs font-bold text-[#b32d2e] hover:underline disabled:opacity-50"
          >
            {item.kind === "custom" ? "حذف المنيو" : "إزالة من القائمة"}
          </button>
        </div>
      ) : null}
    </li>
  );
}

export function WordpressMenuBuilder({
  flatCategories,
  customItems,
  disabled = false,
  statusError,
}: WordpressMenuBuilderProps) {
  const router = useRouter();
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [leftTab, setLeftTab] = useState<"most" | "all" | "search">("most");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [titleDrafts, setTitleDrafts] = useState<Record<number, string>>({});
  const [hrefDrafts, setHrefDrafts] = useState<Record<number, string>>({});
  const [customTitle, setCustomTitle] = useState("");
  const [customHref, setCustomHref] = useState("");
  const [customParentId, setCustomParentId] = useState("0");
  const [items, setItems] = useState<FlatMenuItem[]>(() => buildFlatFromMenu(flatCategories, customItems));
  const [activeId, setActiveId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const [offsetLeft, setOffsetLeft] = useState(0);
  const offsetLeftRef = useRef(0);

  useEffect(() => {
    setItems(buildFlatFromMenu(flatCategories, customItems));
  }, [flatCategories, customItems]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const projected =
    activeId && overId ? getProjection(items, activeId, overId, offsetLeft, INDENT) : null;

  const availableCategories = useMemo(() => {
    const inMenu = new Set(items.map((item) => item.id));
    const notInMenu = flatCategories.filter((item) => !inMenu.has(item.id));
    if (leftTab === "search") {
      const q = search.trim().toLowerCase();
      if (!q) {
        return notInMenu;
      }
      return notInMenu.filter(
        (item) => item.title.toLowerCase().includes(q) || item.slug.toLowerCase().includes(q),
      );
    }
    if (leftTab === "most") {
      return [...notInMenu].sort((a, b) => b.count - a.count).slice(0, 20);
    }
    return [...notInMenu].sort((a, b) => a.title.localeCompare(b.title, "ar"));
  }, [flatCategories, items, leftTab, search]);

  const activeItem = activeId ? items.find((item) => item.id === activeId) : null;

  function toggleExpand(id: number) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function persistStructure(nextItems: FlatMenuItem[]) {
    const ordered = assignSortOrders(nextItems);
    setItems(ordered);
    setIsSaving(true);
    setError("");
    setMessage("");

    const response = await fetch("/api/admin/category-menu-selection/structure", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: ordered.map((item) => ({
          id: item.id,
          slug: item.slug,
          parentOverride: item.parentId,
          sortOrder: item.sortOrder,
          showInMenu: true,
          menuTitle: item.kind === "custom" ? item.menuTitle || item.title : item.menuTitle,
          iconUrl: item.iconUrl || null,
        })),
      }),
    });

    setIsSaving(false);

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      setError(payload?.message || "تعذر حفظ ترتيب القائمة.");
      setItems(buildFlatFromMenu(flatCategories, customItems));
      return false;
    }

    setMessage("تم حفظ ترتيب القائمة.");
    router.refresh();
    return true;
  }

  async function addCustomItem(asChild: boolean) {
    const title = customTitle.trim();
    if (!title) {
      setError("اكتب اسم المنيو.");
      return;
    }

    const parentId = asChild ? Number(customParentId) : 0;
    if (asChild && (!Number.isInteger(parentId) || parentId === 0)) {
      setError("اختار المنيو الأب قبل إضافة منيو فرعية.");
      return;
    }

    const siblingSorts = items.filter((item) => item.parentId === parentId).map((item) => item.sortOrder);
    const sortOrder = (siblingSorts.length ? Math.max(...siblingSorts) : 0) + 10;

    setIsSaving(true);
    setError("");
    setMessage("");

    const response = await fetch("/api/admin/custom-menu-items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        href: customHref.trim() || null,
        parentId,
        sortOrder,
      }),
    });

    setIsSaving(false);

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      setError(payload?.message || "تعذر إضافة المنيو.");
      return;
    }

    setCustomTitle("");
    setCustomHref("");
    setMessage(asChild ? "تمت إضافة المنيو الفرعية." : "تمت إضافة المنيو الرئيسية.");
    router.refresh();
  }

  async function patchCustomItem(displayId: number, body: Record<string, unknown>) {
    setIsSaving(true);
    setError("");
    setMessage("");

    const response = await fetch(`/api/admin/custom-menu-items/${displayId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    setIsSaving(false);

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      setError(payload?.message || "تعذر حفظ المنيو.");
      return false;
    }

    router.refresh();
    return true;
  }

  async function patchCategory(categoryId: number, body: Record<string, unknown>) {
    setIsSaving(true);
    setError("");
    setMessage("");

    const response = await fetch(`/api/admin/category-menu-selection/${categoryId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    setIsSaving(false);

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      setError(payload?.message || "تعذر حفظ إعدادات التصنيف.");
      return false;
    }

    router.refresh();
    return true;
  }

  async function addSelectedToMenu() {
    if (!selectedIds.size) {
      setError("اختر تصنيفاً واحداً على الأقل.");
      return;
    }

    const rootSorts = items.filter((item) => item.depth === 0).map((item) => item.sortOrder);
    let nextSort = (rootSorts.length ? Math.max(...rootSorts) : 0) + 10;
    const inMenuParents = new Set(items.map((item) => item.id));

    const payloadItems = flatCategories
      .filter((item) => selectedIds.has(item.id))
      .map((item) => {
        const sortOrder = nextSort;
        nextSort += 10;
        const wooParentInMenu = item.parent > 0 && inMenuParents.has(item.parent);
        return {
          id: item.id,
          slug: item.slug,
          showInMenu: true,
          sortOrder,
          parentOverride: wooParentInMenu ? item.parent : 0,
        };
      });

    setIsSaving(true);
    setError("");
    setMessage("");

    const response = await fetch("/api/admin/category-menu-selection/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: payloadItems }),
    });

    setIsSaving(false);

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      setError(payload?.message || "تعذر إضافة التصنيفات للقائمة.");
      return;
    }

    setSelectedIds(new Set());
    setMessage(`تمت إضافة ${payloadItems.length} عنصر إلى القائمة.`);
    router.refresh();
  }

  function handleDragStart({ active }: DragStartEvent) {
    setActiveId(Number(active.id));
    setOverId(Number(active.id));
    offsetLeftRef.current = 0;
    setOffsetLeft(0);
  }

  function handleDragMove({ delta }: DragMoveEvent) {
    // RTL: dragging toward visual left (into nesting) increases depth when delta.x is negative
    offsetLeftRef.current = -delta.x;
    setOffsetLeft(-delta.x);
  }

  function handleDragOver({ over }: { over: { id: string | number } | null }) {
    setOverId(over ? Number(over.id) : null);
  }

  async function handleDragEnd({ active, over }: DragEndEvent) {
    const dragOffset = offsetLeftRef.current;
    setActiveId(null);
    setOverId(null);
    offsetLeftRef.current = 0;
    setOffsetLeft(0);

    if (!over) {
      return;
    }

    const activeItemId = Number(active.id);
    const overItemId = Number(over.id);
    const projection = getProjection(items, activeItemId, overItemId, dragOffset, INDENT);
    if (!projection) {
      return;
    }

    const activeIndex = items.findIndex((item) => item.id === activeItemId);
    const overIndex = items.findIndex((item) => item.id === overItemId);
    if (activeIndex < 0 || overIndex < 0) {
      return;
    }

    const subtreeIndexes = getSubtreeIndexes(items, activeIndex);
    const subtree = subtreeIndexes.map((index) => items[index]);
    const remaining = items.filter((_, index) => !subtreeIndexes.includes(index));
    const overIndexInRemaining = remaining.findIndex((item) => item.id === overItemId);
    const insertAt =
      overIndexInRemaining < 0
        ? remaining.length
        : activeIndex < overIndex
          ? overIndexInRemaining + 1
          : overIndexInRemaining;

    const depthDelta = projection.depth - subtree[0].depth;
    const movedSubtree = subtree.map((item, index) =>
      index === 0
        ? { ...item, depth: projection.depth, parentId: projection.parentId }
        : { ...item, depth: item.depth + depthDelta },
    );

    // Fix parentIds for descendants relative to moved root
    const idSet = new Set(movedSubtree.map((item) => item.id));
    const withParents = movedSubtree.map((item, index) => {
      if (index === 0) {
        return item;
      }
      // keep parent if still in subtree, else clamp
      if (idSet.has(item.parentId)) {
        return item;
      }
      return { ...item, parentId: projection.parentId };
    });

    const next = [...remaining.slice(0, insertAt), ...withParents, ...remaining.slice(insertAt)];

    const byId = new Map(next.map((item) => [item.id, item]));
    function depthOf(id: number, seen = new Set<number>()): number {
      const node = byId.get(id);
      if (!node) {
        return 0;
      }
      if (node.parentId === 0 || !byId.has(node.parentId)) {
        return 0;
      }
      if (seen.has(id)) {
        return 0;
      }
      seen.add(id);
      return depthOf(node.parentId, seen) + 1;
    }

    const withDepth = next.map((item) => {
      if (item.parentId !== 0 && !byId.has(item.parentId)) {
        return { ...item, parentId: 0, depth: 0 };
      }
      return { ...item, depth: depthOf(item.id) };
    });

    await persistStructure(withDepth);
  }

  function handleDragCancel() {
    setActiveId(null);
    setOverId(null);
    offsetLeftRef.current = 0;
    setOffsetLeft(0);
  }

  return (
    <div className="space-y-4" dir="rtl">
      {statusError ? (
        <div className="rounded border border-[#dba617] bg-[#fcf9e8] px-4 py-3 text-sm text-zinc-500">
          أزرار التحكم تحتاج تفعيل قاعدة البيانات عبر `DATABASE_URL`.
          <span className="mt-1 block font-mono text-xs">{statusError}</span>
        </div>
      ) : null}

      {error ? <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {message ? (
        <p className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
        <aside className="rounded border border-brand-gray bg-white">
          <div className="border-b border-brand-gray bg-zinc-100 px-4 py-3">
            <h2 className="text-sm font-bold text-brand-navy">إضافة عناصر للقائمة</h2>
          </div>

          <details open className="border-b border-brand-gray">
            <summary className="cursor-pointer list-none bg-zinc-50 px-4 py-3 text-sm font-bold text-brand-navy marker:content-none [&::-webkit-details-marker]:hidden">
              <span className="inline-flex w-full items-center justify-between">
                تصنيفات المنتجات
                <span className="text-xs font-normal text-zinc-500">▾</span>
              </span>
            </summary>

            <div className="px-3 pb-3 pt-1">
              <div className="mb-2 flex gap-1 border-b border-brand-gray text-xs">
                {(
                  [
                    ["most", "الأكثر استخداماً"],
                    ["all", "عرض الكل"],
                    ["search", "بحث"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLeftTab(key)}
                    className={`-mb-px border-b-2 px-2 py-2 font-bold ${
                      leftTab === key
                        ? "border-brand-gold text-brand-navy"
                        : "border-transparent text-zinc-500 hover:text-brand-navy"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {leftTab === "search" ? (
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="ابحث عن تصنيف..."
                  className="mb-2 w-full rounded border border-zinc-400 px-2 py-1.5 text-sm"
                />
              ) : null}

              <div className="max-h-80 overflow-y-auto rounded border border-brand-gray bg-white p-2">
                {!availableCategories.length ? (
                  <p className="px-1 py-3 text-xs text-zinc-500">لا توجد تصنيفات متاحة للإضافة.</p>
                ) : (
                  <ul className="space-y-1">
                    {availableCategories.map((category) => (
                      <li key={category.id}>
                        <label className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-sm text-brand-navy hover:bg-brand-gold/15">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={selectedIds.has(category.id)}
                            disabled={disabled || isSaving}
                            onChange={() => toggleSelect(category.id)}
                          />
                          <span>
                            {category.title}
                            <span className="mt-0.5 block text-[11px] text-zinc-500">{category.count} منتج</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-brand-navy">
                  <input
                    type="checkbox"
                    checked={
                      availableCategories.length > 0 &&
                      availableCategories.every((item) => selectedIds.has(item.id))
                    }
                    disabled={disabled || isSaving || !availableCategories.length}
                    onChange={(event) =>
                      setSelectedIds(
                        event.target.checked ? new Set(availableCategories.map((item) => item.id)) : new Set(),
                      )
                    }
                  />
                  تحديد الكل
                </label>
                <button
                  type="button"
                  disabled={disabled || isSaving || !selectedIds.size}
                  onClick={addSelectedToMenu}
                  className="rounded bg-brand-gold px-3 py-1.5 text-xs font-bold text-black hover:bg-brand-gold-dark disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSaving ? "جارٍ الإضافة..." : "إضافة إلى القائمة"}
                </button>
              </div>
            </div>
          </details>

          <details open className="border-b border-brand-gray">
            <summary className="cursor-pointer list-none bg-zinc-50 px-4 py-3 text-sm font-bold text-brand-navy marker:content-none [&::-webkit-details-marker]:hidden">
              <span className="inline-flex w-full items-center justify-between">
                رابط مخصص
                <span className="text-xs font-normal text-zinc-500">▾</span>
              </span>
            </summary>
            <div className="space-y-3 px-3 pb-3 pt-2">
              <label className="grid gap-1 text-xs font-bold text-brand-navy">
                اسم المنيو
                <input
                  type="text"
                  value={customTitle}
                  disabled={disabled || isSaving}
                  onChange={(event) => setCustomTitle(event.target.value)}
                  placeholder="مثال: الشراء الجماعي"
                  className="rounded border border-zinc-400 px-2 py-1.5 text-sm"
                />
              </label>
              <label className="grid gap-1 text-xs font-bold text-brand-navy">
                الرابط اختياري
                <input
                  type="text"
                  value={customHref}
                  disabled={disabled || isSaving}
                  onChange={(event) => setCustomHref(event.target.value)}
                  placeholder="/Groupbuying أو /outlet أو رابط خارجي"
                  className="rounded border border-zinc-400 px-2 py-1.5 text-sm"
                />
              </label>
              <label className="grid gap-1 text-xs font-bold text-brand-navy">
                المنيو الأب للفرعية
                <select
                  value={customParentId}
                  disabled={disabled || isSaving}
                  onChange={(event) => setCustomParentId(event.target.value)}
                  className="rounded border border-zinc-400 px-2 py-1.5 text-sm"
                >
                  <option value="0">بدون أب</option>
                  {items.map((item) => (
                    <option key={item.id} value={String(item.id)}>
                      {`${"— ".repeat(item.depth)}${item.menuTitle?.trim() || item.title}`}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={disabled || isSaving}
                  onClick={() => void addCustomItem(false)}
                  className="rounded bg-brand-gold px-3 py-1.5 text-xs font-bold text-black hover:bg-brand-gold-dark disabled:opacity-50"
                >
                  إضافة كمنيو رئيسية
                </button>
                <button
                  type="button"
                  disabled={disabled || isSaving}
                  onClick={() => void addCustomItem(true)}
                  className="rounded border border-brand-navy bg-white px-3 py-1.5 text-xs font-bold text-brand-navy disabled:opacity-50"
                >
                  إضافة كمنيو فرعية
                </button>
              </div>
              <p className="text-[11px] leading-5 text-zinc-500">
                لو الرابط فاضي تبقى المنيو عنوان تجميعي يفتح العناصر اللي تحتها.
              </p>
            </div>
          </details>
        </aside>

        <section className="rounded border border-brand-gray bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-gray bg-zinc-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-brand-navy">هيكل القائمة</h2>
              <p className="mt-1 text-xs text-zinc-500">
                اسحب العناصر لإعادة الترتيب أو التداخل. أول عنصر رئيسي يظهر يمين شريط المنيو.
              </p>
            </div>
            <button
              type="button"
              disabled={disabled || isSaving}
              onClick={() => {
                setMessage("كل تغيير يُحفظ مباشرة. القائمة محدّثة.");
                router.refresh();
              }}
              className="rounded bg-brand-gold px-4 py-2 text-xs font-bold text-black hover:bg-brand-gold-dark disabled:opacity-50"
            >
              حفظ القائمة
            </button>
          </div>

          <div className="p-4">
            {!items.length ? (
              <div className="rounded border border-dashed border-brand-gray bg-zinc-50 px-4 py-10 text-center text-sm text-zinc-500">
                أضف تصنيفات أو روابط مخصصة من العمود الأيسر لبناء القائمة.
              </div>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={handleDragStart}
                onDragMove={handleDragMove}
                onDragOver={handleDragOver}
                onDragEnd={handleDragEnd}
                onDragCancel={handleDragCancel}
              >
                <SortableContext items={items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
                  <ul className="space-y-2">
                    {items.map((item) => (
                      <SortableMenuRow
                        key={item.id}
                        item={item}
                        projectedDepth={
                          item.id === activeId && projected ? projected.depth : undefined
                        }
                        expanded={expandedIds.has(item.id)}
                        disabled={disabled}
                        isSaving={isSaving}
                        titleDraft={titleDrafts[item.id] ?? item.menuTitle ?? ""}
                        hrefDraft={hrefDrafts[item.id] ?? item.href ?? ""}
                        onToggleExpand={() => toggleExpand(item.id)}
                        onTitleDraftChange={(value) =>
                          setTitleDrafts((prev) => ({ ...prev, [item.id]: value }))
                        }
                        onHrefDraftChange={(value) =>
                          setHrefDrafts((prev) => ({ ...prev, [item.id]: value }))
                        }
                        onSaveTitle={async () => {
                          const draft = (titleDrafts[item.id] ?? item.menuTitle ?? "").trim();
                          if (item.kind === "custom") {
                            const ok = await patchCustomItem(item.id, {
                              title: draft || item.title,
                              parentId: item.parentId,
                              sortOrder: item.sortOrder,
                              iconUrl: item.iconUrl || null,
                            });
                            if (ok) {
                              setMessage("تم حفظ اسم العرض.");
                            }
                            return;
                          }
                          const ok = await patchCategory(item.id, {
                            slug: item.slug,
                            showInMenu: true,
                            parentOverride: item.parentId,
                            sortOrder: item.sortOrder,
                            iconUrl: item.iconUrl || null,
                            menuTitle: draft || null,
                            clearMenuTitle: !draft,
                          });
                          if (ok) {
                            setMessage("تم حفظ اسم العرض.");
                          }
                        }}
                        onSaveHref={async () => {
                          const draft = (hrefDrafts[item.id] ?? item.href ?? "").trim();
                          const ok = await patchCustomItem(item.id, {
                            href: draft || null,
                            parentId: item.parentId,
                            sortOrder: item.sortOrder,
                            iconUrl: item.iconUrl || null,
                          });
                          if (ok) {
                            setMessage("تم حفظ الرابط.");
                          }
                        }}
                        onSetIcon={async (url, clear) => {
                          if (item.kind === "custom") {
                            await patchCustomItem(item.id, {
                              parentId: item.parentId,
                              sortOrder: item.sortOrder,
                              iconUrl: url,
                              clearIcon: clear,
                            });
                            return;
                          }
                          await patchCategory(item.id, {
                            slug: item.slug,
                            showInMenu: true,
                            parentOverride: item.parentId,
                            sortOrder: item.sortOrder,
                            menuTitle: item.menuTitle,
                            iconUrl: url,
                            clearIcon: clear,
                          });
                        }}
                        onUploadIcon={async (file) => {
                          if (!file) {
                            return;
                          }
                          const formData = new FormData();
                          formData.set("file", file);
                          formData.set("purpose", "category-icon");
                          setIsSaving(true);
                          const response = await fetch("/api/admin/upload", {
                            method: "POST",
                            body: formData,
                          });
                          const payload = (await response.json().catch(() => null)) as {
                            url?: string;
                            message?: string;
                          } | null;
                          setIsSaving(false);
                          if (!response.ok || !payload?.url) {
                            setError(payload?.message || "تعذر رفع الأيقونة.");
                            return;
                          }
                          if (item.kind === "custom") {
                            await patchCustomItem(item.id, {
                              parentId: item.parentId,
                              sortOrder: item.sortOrder,
                              iconUrl: payload.url,
                            });
                            return;
                          }
                          await patchCategory(item.id, {
                            slug: item.slug,
                            showInMenu: true,
                            parentOverride: item.parentId,
                            sortOrder: item.sortOrder,
                            menuTitle: item.menuTitle,
                            iconUrl: payload.url,
                          });
                        }}
                        onRemove={async () => {
                          if (item.kind === "custom") {
                            setIsSaving(true);
                            setError("");
                            const response = await fetch(`/api/admin/custom-menu-items/${item.id}`, {
                              method: "DELETE",
                            });
                            setIsSaving(false);
                            if (!response.ok) {
                              const payload = (await response.json().catch(() => null)) as { message?: string } | null;
                              setError(payload?.message || "تعذر حذف المنيو.");
                              return;
                            }
                            setMessage("تم حذف المنيو.");
                            router.refresh();
                            return;
                          }
                          const ok = await patchCategory(item.id, {
                            slug: item.slug,
                            showInMenu: false,
                            parentOverride: item.parentId,
                            sortOrder: item.sortOrder,
                            menuTitle: item.menuTitle,
                            iconUrl: item.iconUrl || null,
                          });
                          if (ok) {
                            setMessage("تمت إزالة العنصر من القائمة.");
                          }
                        }}
                      />
                    ))}
                  </ul>
                </SortableContext>
                <DragOverlay>
                  {activeItem ? (
                    <div className="rounded border border-brand-navy bg-white px-3 py-2 text-sm font-bold shadow-lg">
                      {activeItem.menuTitle?.trim() || activeItem.title}
                    </div>
                  ) : null}
                </DragOverlay>
              </DndContext>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
