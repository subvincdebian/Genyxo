"use client";
import { Bone, bones, SkeletonShell } from "@/shared/ui/Skeleton";
import { useLabels } from "./page-tools";

const NAMES = ["46%", "62%", "38%", "54%"];
const NOTES = ["78%", "64%", "88%", "70%"];
const TILES = [220, 150, 270, 190, 168, 240, 150, 210, 260, 160, 200, 230];

export function RowBones({ count = 6, switches = false }: { count?: number; switches?: boolean }) {
  return <ul className="pl-list">{bones(count, (index) => <li className="pl-row" key={index}><span className="pl-row-main" style={{ display: "flex", alignItems: "center" }}><Bone width={44} height={44} radius={12} /><span className="pl-row-copy" style={{ flex: 1, display: "grid", gap: 9 }}><Bone width={NAMES[index % 4]} height={13} /><Bone width={NOTES[index % 4]} height={11} /></span></span><Bone width={switches ? 38 : 24} height={24} radius={999} /></li>)}</ul>;
}

export function CatalogSkeleton({ sections = 2 }: { sections?: number }) {
  const l = useLabels();
  return <SkeletonShell label={l("loading", "Loading")}>{bones(sections, (index) => <section className="pl-section" key={index}><h2 className="pl-section-title"><Bone width={128 + index * 26} height={18} /></h2><RowBones count={index ? 6 : 4} /></section>)}</SkeletonShell>;
}

export function RowsSkeleton({ count = 8, switches }: { count?: number; switches?: boolean }) {
  const l = useLabels();
  return <SkeletonShell label={l("loading", "Loading")}><RowBones count={count} switches={switches} /></SkeletonShell>;
}

export function InstalledSkeleton() {
  return <>{bones(6, (index) => <Bone key={index} width={52} height={52} radius={14} />)}</>;
}

export function LibrarySkeleton({ view }: { view: "grid" | "list" | "folders" }) {
  const l = useLabels();
  return <SkeletonShell label={l("loading", "Loading")}>
    {view === "folders" ? <div className="lb-folders">{bones(8, (index) => <Bone key={index} height={62} radius={16} />)}</div>
      : view === "list" ? <div className="lb-list">{bones(8, (index) => <div className="lb-tile" key={index} style={{ display: "flex", alignItems: "center", gap: 14, padding: 8 }}><Bone width={56} height={56} radius={12} /><span style={{ flex: 1, display: "grid", gap: 9 }}><Bone width={NAMES[index % 4]} height={13} /><Bone width={130} height={11} /></span></div>)}</div>
      : <div style={{ columns: "232px", columnGap: 16 }}>{TILES.map((height, index) => <div key={index} style={{ breakInside: "avoid", marginBottom: 16 }}><Bone height={height} radius={18} /></div>)}</div>}
  </SkeletonShell>;
}

export function ProjectsSkeleton() {
  const l = useLabels();
  return <SkeletonShell label={l("loading", "Loading")}><ul className="pj-cards">{bones(8, (index) => <li key={index}><span className="pj-card"><Bone width={44} height={44} radius={12} /><span className="pj-copy" style={{ flex: 1, gap: 9 }}><Bone width={NAMES[index % 4]} height={14} /><Bone width={74} height={11} /></span></span></li>)}</ul></SkeletonShell>;
}

export function ProjectSkeleton() {
  const l = useLabels();
  return <SkeletonShell label={l("loading", "Loading")}>
    <header className="lb-head"><h1 className="pj-title"><Bone width={30} height={30} radius={9} /><Bone width={220} height={26} /></h1><div className="lb-toolbar"><Bone width={40} height={40} radius={999} /><Bone width={122} height={44} radius={999} /></div></header>
    {bones(3, (index) => <section className="pj-block" key={index}><header><Bone width={104} height={14} /></header>{index === 2 ? bones(5, (row) => <div key={row} style={{ display: "flex", justifyContent: "space-between", padding: "16px 0" }}><Bone width={NAMES[row % 4]} height={13} /><Bone width={48} height={11} /></div>) : <span style={{ display: "grid", gap: 10 }}><Bone width="92%" height={12} /><Bone width="64%" height={12} /></span>}</section>)}
  </SkeletonShell>;
}

export function PluginSkeleton() {
  const l = useLabels();
  return <SkeletonShell label={l("loading", "Loading")}>
    <header className="pl-detail-head"><Bone width={72} height={72} radius={20} /><div className="pl-detail-title" style={{ flex: 1, display: "grid", gap: 11 }}><Bone width={190} height={26} /><Bone width="68%" height={13} /></div><div className="pl-detail-actions"><Bone width={118} height={42} radius={999} /></div></header>
    <Bone height={208} radius={22} />
    <span style={{ display: "grid", gap: 11, margin: "28px 0 34px" }}><Bone width="96%" /><Bone width="88%" /><Bone width="54%" /></span>
    <section className="pl-detail-section"><h2><Bone width={96} height={17} /></h2><RowBones count={2} /></section>
  </SkeletonShell>;
}

export function SkillSkeleton() {
  const l = useLabels();
  return <SkeletonShell label={l("loading", "Loading")}><span style={{ display: "grid", gap: 14 }}><Bone width={210} height={12} /><Bone width="86%" height={14} /><Bone height={54} radius={14} /><Bone height={230} radius={14} /><span style={{ display: "flex", justifyContent: "flex-end" }}><Bone width={104} height={42} radius={999} /></span></span></SkeletonShell>;
}

export function TasksSkeleton() {
  const l = useLabels();
  return <SkeletonShell label={l("loading", "Loading")}><ul className="gx-sched-rows">{bones(4, (index) => <li key={index}><Bone width={44} height={44} radius={12} /><span className="gx-sched-copy" style={{ display: "grid", gap: 9 }}><Bone width={NAMES[index % 4]} height={13} /><Bone width={NOTES[index % 4]} height={11} /></span><Bone width={24} height={24} radius={999} /></li>)}</ul></SkeletonShell>;
}
