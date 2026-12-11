import { useEffect, useRef, useState } from 'react';
import type { Project } from '../api';

export function ProjectSwitcher({ project, projects, onSelect, onProjects }: {
  project: Project; projects: Project[]; onSelect: (id: number) => void; onProjects: () => void;
}) {
  const [open, setOpen] = useState(false);
  const switcher = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !switcher.current?.contains(event.target)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return <div className="project-switcher" ref={switcher}>
    <button type="button" className="project-switcher-trigger" ref={trigger}
      aria-expanded={open} aria-controls="project-switcher-list"
      onClick={() => setOpen(previous => !previous)}>
      <span>{project.name}</span><span aria-hidden="true">▾</span>
    </button>
    <ul id="project-switcher-list" className="project-switcher-list" hidden={!open}>
      {projects.filter(item => item.id !== project.id).map(item => <li key={item.id}>
        <button type="button" onClick={() => {
          setOpen(false);
          trigger.current?.focus();
          onSelect(item.id);
        }}>{item.name}</button>
      </li>)}
      <li className="project-switcher-all"><button type="button" onClick={onProjects}>Все проекты</button></li>
    </ul>
  </div>;
}
