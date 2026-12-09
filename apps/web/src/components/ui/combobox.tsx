/**
 * Combobox — 可搜索下拉选择（FE 2.0 UI-01）
 *
 * 轻量零依赖实现：input 输入即过滤 + 键盘导航（↑/↓/Enter/Escape/Home/End）。
 * ARIA：combobox → listbox → option（aria-selected / aria-activedescendant）。
 * 受控：value（选中项 value）/ onValueChange；search 可选受控（外部过滤时传 options 已过滤）。
 *
 * 弹出层使用 portal + fixed 定位渲染到 document.body：避免被表格 overflow-x-auto /
 * 对话框 overflow 等祖先裁剪（物料选择下拉被盖住、需滚动才能看到的问题）。
 */
'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CONTROL_CLASS } from '@/components/design-system';
import { Icon } from './icon';

export interface ComboboxOption {
  value: string;
  label: string;
  /** 可选副文案（右对齐） */
  hint?: string;
}

export interface ComboboxProps {
  options: ComboboxOption[];
  /** 选中项 value（null = 未选） */
  value: string | null;
  onValueChange: (value: string | null) => void;
  placeholder?: string;
  /** 允许一键清空 */
  clearable?: boolean;
  /** 搜索词受控（外部过滤）；缺省内部过滤 */
  search?: string;
  onSearchChange?: (search: string) => void;
  invalid?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  /** 无匹配文案 */
  emptyText?: string;
  className?: string;
}

const SIZE_CLASS: Record<'sm' | 'md', string> = {
  sm: 'h-8 pl-2.5 pr-8 text-sm',
  md: 'h-10 pl-3 pr-9 text-sm',
};

/** 弹出层最大高度（约 12 行，尽量铺满可用空间） */
const LIST_MAX_HEIGHT = 480;
/** 弹出层与触发器的间距（对齐原 mt-1） */
const LIST_GAP = 4;
/** 弹出层距视口边缘的留白 */
const LIST_VIEWPORT_MARGIN = 12;
/** 弹出层 z-index（置于 dialog/drawer z-50 之上，确保在弹层内也可见） */
const LIST_Z_INDEX = 9999;

interface ListboxPosition {
  left: number;
  width: number;
  /** placement = bottom 时的 top（固定定位） */
  top: number | null;
  /** placement = top 时的 bottom（固定定位，向上展开） */
  bottom: number | null;
  maxHeight: number;
}

export function Combobox({
  options,
  value,
  onValueChange,
  placeholder,
  clearable = false,
  search: searchProp,
  onSearchChange,
  invalid = false,
  disabled = false,
  size = 'md',
  emptyText = '无匹配选项',
  className = '',
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [internalSearch, setInternalSearch] = useState('');
  const search = searchProp !== undefined ? searchProp : internalSearch;

  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxRef = useRef<HTMLUListElement>(null);
  const [listboxPos, setListboxPos] = useState<ListboxPosition | null>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, search]);

  useEffect(() => setActiveIndex(0), [filtered.length]);

  // 计算弹出层位置（脱离 overflow 裁剪：portal + fixed 定位）
  const updateListboxPos = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const viewportH = window.innerHeight;
    const spaceBelow = viewportH - rect.bottom;
    // 向空间更大的一侧展开（下方不足时向上翻转），尽量铺满可用空间
    const placeBelow = spaceBelow >= rect.top;
    const available = placeBelow ? spaceBelow : rect.top;
    const maxHeight = Math.max(
      0,
      Math.min(LIST_MAX_HEIGHT, available - LIST_GAP - LIST_VIEWPORT_MARGIN),
    );
    setListboxPos({
      left: rect.left,
      width: rect.width,
      top: placeBelow ? rect.bottom + LIST_GAP : null,
      bottom: placeBelow ? null : viewportH - rect.top + LIST_GAP,
      maxHeight,
    });
  }, []);

  // 打开时计算位置；随窗口滚动/缩放重算（捕获 overflow 容器滚动），关闭时清空
  useEffect(() => {
    if (!open) {
      setListboxPos(null);
      return;
    }
    updateListboxPos();
    window.addEventListener('resize', updateListboxPos);
    window.addEventListener('scroll', updateListboxPos, true);
    return () => {
      window.removeEventListener('resize', updateListboxPos);
      window.removeEventListener('scroll', updateListboxPos, true);
    };
  }, [open, updateListboxPos]);

  // 点击外部关闭（弹出层已 portal 到 body，需同时排除 root 与 listbox）
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      const inRoot = rootRef.current?.contains(target) ?? false;
      const inListbox = listboxRef.current?.contains(target) ?? false;
      if (!inRoot && !inListbox) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const setSearch = (next: string) => {
    if (searchProp === undefined) setInternalSearch(next);
    onSearchChange?.(next);
    setOpen(true);
  };

  const selectOption = (opt: ComboboxOption) => {
    onValueChange(opt.value);
    setOpen(false);
    setSearch('');
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
        setOpen(true);
        if (e.key !== 'Enter') e.preventDefault();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActiveIndex((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActiveIndex((i) => (filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length));
        break;
      case 'Home':
        e.preventDefault();
        setActiveIndex(0);
        break;
      case 'End':
        e.preventDefault();
        setActiveIndex(filtered.length - 1);
        break;
      case 'Enter': {
        e.preventDefault();
        const opt = filtered[activeIndex];
        if (opt) selectOption(opt);
        break;
      }
      case 'Escape':
        e.preventDefault();
        setOpen(false);
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  };

  const activeId = open && filtered[activeIndex] ? listboxId + '-opt-' + activeIndex : undefined;

  const listbox = open && listboxPos ? (
    <ul
      ref={listboxRef}
      id={listboxId}
      role="listbox"
      style={{
        position: 'fixed',
        left: listboxPos.left,
        width: listboxPos.width,
        ...(listboxPos.top !== null
          ? { top: listboxPos.top }
          : { bottom: listboxPos.bottom ?? 0 }),
        maxHeight: listboxPos.maxHeight,
        zIndex: LIST_Z_INDEX,
      }}
      className="animate-dropdown-in border-border bg-surface shadow-elevation-md overflow-auto rounded-md border py-1"
    >
      {filtered.length === 0 ? (
        <li className="text-ink-muted px-3 py-2 text-sm">{emptyText}</li>
      ) : (
        filtered.map((opt, i) => {
          const isActive = i === activeIndex;
          const isSelected = opt.value === value;
          return (
            <li
              key={opt.value}
              id={listboxId + '-opt-' + i}
              role="option"
              aria-selected={isSelected}
              onMouseEnter={() => setActiveIndex(i)}
              onClick={() => selectOption(opt)}
              className={[
                'flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm transition-colors duration-100',
                isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-primary',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <span className="truncate">{opt.label}</span>
              {isSelected ? (
                <span className="text-brand-600 shrink-0">
                  <Icon name="check" size={14} />
                </span>
              ) : opt.hint ? (
                <span className="text-ink-muted shrink-0 text-xs">{opt.hint}</span>
              ) : null}
            </li>
          );
        })
      )}
    </ul>
  ) : null;

  return (
    <div ref={rootRef} className={['relative', className].filter(Boolean).join(' ')}>
      <div className="relative">
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          aria-invalid={invalid || undefined}
          disabled={disabled}
          value={open ? search : (selected?.label ?? search)}
          placeholder={placeholder}
          onChange={(e) => setSearch(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          className={[
            CONTROL_CLASS,
            'transition-colors duration-150 ease-out',
            invalid
              ? 'border-status-danger-border focus:border-status-danger-text'
              : 'focus:border-brand-500',
            SIZE_CLASS[size],
            'pr-9',
          ]
            .filter(Boolean)
            .join(' ')}
        />
        <span className="text-ink-muted pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">
          {clearable && (selected || search) ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label="清空"
              onClick={(e) => {
                e.stopPropagation();
                onValueChange(null);
                setSearch('');
                inputRef.current?.focus();
              }}
              className="text-ink-muted hover:text-ink-primary pointer-events-auto rounded p-0.5 transition-colors"
            >
              <Icon name="x" size={14} />
            </button>
          ) : (
            <Icon name="chevron-down" size={16} />
          )}
        </span>
      </div>

      {listbox ? createPortal(listbox, document.body) : null}
    </div>
  );
}
