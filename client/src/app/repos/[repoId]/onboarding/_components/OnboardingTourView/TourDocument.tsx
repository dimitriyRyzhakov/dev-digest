/* TourDocument — a stored tour: "On this page" TOC, header, banners and the five
   collapsible section cards. Internal to OnboardingTourView (not exported from
   the folder). Paths, commands and model text are untrusted: plain text, or
   escaped Markdown in the Architecture card. */
"use client";

import React from "react";
import type { OnboardingTour, OnboardingTourState, TourSectionId } from "@devdigest/shared";
import { ArchitectureBody } from "../ArchitectureBody";
import { CriticalPathsList } from "../CriticalPathsList";
import { FirstTasksGrid } from "../FirstTasksGrid";
import { ReadingPathList } from "../ReadingPathList";
import { RunStepsList } from "../RunStepsList";
import { TourBanners } from "../TourBanners";
import { TourHeader } from "../TourHeader";
import { TourSectionCard } from "../TourSectionCard";
import { TourToc } from "../TourToc";
import { COPY_KEY, SECTION_ICON, SECTION_IDS } from "./constants";
import { isSectionEmpty, sectionAnchor, stepFromCopyKey, toggled, tourUrl } from "./helpers";
import { useCopy } from "./useCopy";
import { useHashSection } from "./useHashSection";
import { useSectionInView } from "./useSectionInView";
import { s } from "./styles";

interface TourDocumentProps {
  state: OnboardingTourState;
  tour: OnboardingTour;
  name: string;
  repoFullName: string | null;
  onRegenerate: () => void;
  /** The generate request itself is in flight. */
  pending: boolean;
}

const here = () => ({ origin: window.location.origin, pathname: window.location.pathname });

export function TourDocument({ state, tour, name, repoFullName, onRegenerate, pending }: TourDocumentProps) {
  const { copied, copy } = useCopy();
  const [collapsed, setCollapsed] = React.useState<ReadonlySet<TourSectionId>>(() => new Set());
  const expand = React.useCallback(
    (id: TourSectionId) => setCollapsed((c) => (c.has(id) ? toggled(c, id) : c)),
    [],
  );
  useHashSection(true, expand);
  const active = useSectionInView(SECTION_IDS, true);
  const running = state.generation.running || pending;
  const copiedStep = stepFromCopyKey(copied);

  return (
    <div style={s.layout}>
      <aside style={s.toc}>
        <TourToc ids={SECTION_IDS} active={active} anchorOf={sectionAnchor} onSelect={expand} />
      </aside>
      <div style={s.main}>
        <TourHeader
          name={name}
          tour={tour}
          running={running}
          onRegenerate={onRegenerate}
          share={{ copied: copied === COPY_KEY.share, onCopy: () => copy(COPY_KEY.share, tourUrl(here())) }}
        />
        <TourBanners state={state} onRegenerate={onRegenerate} busy={running} />
        {SECTION_IDS.map((id) => (
          <TourSectionCard
            key={id}
            id={id}
            anchor={sectionAnchor(id)}
            icon={SECTION_ICON[id]}
            notes={tour.sections[id]}
            empty={isSectionEmpty(tour.sections, id)}
            open={!collapsed.has(id)}
            onToggle={() => setCollapsed((c) => toggled(c, id))}
            link={{ copied: copied === COPY_KEY.link(id), onCopy: () => copy(COPY_KEY.link(id), tourUrl(here(), id)) }}
          >
            <SectionBody
              id={id}
              tour={tour}
              repoFullName={repoFullName}
              copiedStep={copiedStep}
              onCopyStep={(i, command) => copy(COPY_KEY.step(i), command)}
            />
          </TourSectionCard>
        ))}
      </div>
    </div>
  );
}

interface SectionBodyProps {
  id: TourSectionId;
  tour: OnboardingTour;
  repoFullName: string | null;
  copiedStep: number | null;
  onCopyStep: (index: number, command: string) => void;
}

function SectionBody({ id, tour, repoFullName, copiedStep, onCopyStep }: SectionBodyProps) {
  const { sections, commit_sha: sha } = tour;
  switch (id) {
    case "architecture":
      return <ArchitectureBody arch={sections.architecture} />;
    case "critical_paths":
      return <CriticalPathsList items={sections.critical_paths.items} repoFullName={repoFullName} sha={sha} />;
    case "run_locally":
      return <RunStepsList items={sections.run_locally.items} copiedIndex={copiedStep} onCopy={onCopyStep} />;
    case "reading_path":
      return <ReadingPathList items={sections.reading_path.items} repoFullName={repoFullName} sha={sha} />;
    case "first_tasks":
      return <FirstTasksGrid items={sections.first_tasks.items} />;
  }
}
