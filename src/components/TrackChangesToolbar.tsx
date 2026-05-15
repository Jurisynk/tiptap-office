'use client';

import React from 'react';
import { GitCompare } from 'lucide-react';
import type { UseTrackChangesReturn } from '../hooks/useTrackChanges';

interface ToolbarButtonProps {
  onClick: () => void;
  isActive?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  title?: string;
}

const ToolbarButton: React.FC<ToolbarButtonProps> = ({
  onClick,
  isActive = false,
  disabled = false,
  children,
  title,
}) => (
  <button
    onClick={onClick}
    disabled={disabled}
    title={title}
    className={`
      p-2 rounded-md transition-colors
      ${isActive
        ? 'bg-[#111111] text-white'
        : 'text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
      }
      ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
    `}
  >
    {children}
  </button>
);

interface TrackChangesToolbarProps {
  trackChanges: UseTrackChangesReturn;
  /** When locked, suggestion mode cannot be toggled off and accept/reject are hidden */
  locked?: boolean;
}

const TrackChangesToolbar: React.FC<TrackChangesToolbarProps> = ({ trackChanges, locked = false }) => {
  const { enabled, suggestionCount, toggleSuggestionMode } = trackChanges;

  return (
    <div className="flex items-center gap-1">
      {/* Toggle suggestion mode — disabled when locked (reviewer) */}
      <ToolbarButton
        onClick={locked ? () => {} : toggleSuggestionMode}
        isActive={enabled}
        disabled={locked}
        title={locked ? 'Suggestion mode (locked for reviewers)' : enabled ? 'Disable Track Changes' : 'Enable Track Changes'}
      >
        <GitCompare size={18} />
      </ToolbarButton>

      {/* Suggestion count badge */}
      {suggestionCount > 0 && (
        <span className="ml-1 px-2 py-0.5 text-xs font-medium rounded-full bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300">
          {suggestionCount}
        </span>
      )}
    </div>
  );
};

export default TrackChangesToolbar;
