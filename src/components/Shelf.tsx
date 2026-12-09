import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Course, Material } from '../data/types';
import './Shelf.css';

type Drag = { id: string; pointer: number; startX: number; startY: number; x: number; y: number; moved: boolean };

/** The shelf is the app's signature: each book gets wider as its course holds more files. */
export function Shelf({ courses, materials, onReorder }: {
  courses: Course[]; materials: Material[]; onReorder?: (id: string, targetId: string) => Promise<void>;
}) {
  const shelf = useRef<HTMLDivElement>(null);
  const gesture = useRef<Drag | null>(null);
  const frame = useRef(0);
  const suppressClick = useRef(false);
  const saving = useRef(false);
  const [dragging, setDragging] = useState<string>();
  const [target, setTarget] = useState<string>();
  const [options, setOptions] = useState<string>();
  const [status, setStatus] = useState('');
  const canReorder = Boolean(onReorder && courses.length > 1);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function targetAt(x: number, y: number) {
    const card = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-shelf-course]');
    return card?.parentElement === shelf.current ? card?.dataset.shelfCourse : undefined;
  }

  function tick() {
    const drag = gesture.current;
    const list = shelf.current;
    if (!drag?.moved || !list) return;
    const bounds = list.getBoundingClientRect();
    if (drag.y >= bounds.top && drag.y <= bounds.bottom) {
      if (drag.x <= bounds.left + 32 && drag.x >= bounds.left - 16) list.scrollLeft -= 9;
      if (drag.x >= bounds.right - 32 && drag.x <= bounds.right + 16) list.scrollLeft += 9;
    }
    const next = targetAt(drag.x, drag.y);
    setTarget(next === drag.id ? undefined : next);
    frame.current = requestAnimationFrame(tick);
  }

  async function reorder(id: string, targetId: string) {
    if (!onReorder || saving.current || id === targetId) return;
    const course = courses.find((entry) => entry.id === id);
    const index = courses.findIndex((entry) => entry.id === targetId);
    if (!course || index < 0) return;
    saving.current = true;
    setStatus('');
    try {
      await onReorder(id, targetId);
      setStatus(`${course.name} moved to position ${index + 1} of ${courses.length}.`);
    } catch {
      setStatus('Could not save the new order. Try again.');
    } finally {
      saving.current = false;
    }
  }

  function start(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0 || !event.isPrimary || gesture.current || saving.current) return;
    const { clientX: x, clientY: y, pointerId: pointer } = event;
    suppressClick.current = false;
    gesture.current = { id, pointer, startX: x, startY: y, x, y, moved: false };
    event.currentTarget.setPointerCapture(pointer);
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (!drag.moved && Math.hypot(drag.x - drag.startX, drag.y - drag.startY) >= 7) {
      drag.moved = true;
      suppressClick.current = true;
      setOptions(undefined);
      setDragging(drag.id);
      tick();
    }
  }

  function finish(event: PointerEvent<HTMLButtonElement>, dropped: boolean) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    gesture.current = null;
    cancelAnimationFrame(frame.current);
    setDragging(undefined);
    setTarget(undefined);
    const to = dropped && drag.moved && targetAt(event.clientX, event.clientY);
    if (to && to !== drag.id) void reorder(drag.id, to);
  }

  return (
    <>
      <div className="shelf" ref={shelf}>
        {courses.map((course, index) => {
          const count = materials.filter((material) => material.courseId === course.id).length;
          return (
            <div className="shelf-card" key={course.id} data-shelf-course={course.id}
              data-dragging={dragging === course.id || undefined} data-drop-target={target === course.id || undefined}>
              <Link
                to={`/courses/${course.id}`}
                className={`book${canReorder ? ' book-reorderable' : ''}`}
                style={{ '--spine': course.color, '--extra': `${Math.min(count, 12) * 7}px` } as CSSProperties}
              >
                <span className="book-title">{course.name}</span>
                {/* A course made from a calendar often only has its code; show it once, and say how to add the name. */}
                {course.code && course.code.trim().toLowerCase() !== course.name.trim().toLowerCase()
                  ? <span className="book-code">{course.code}</span>
                  : course.code && <span className="book-code book-hint">Add the course name</span>}
                <span className="book-count">{count === 1 ? '1 file' : `${count} files`}</span>
              </Link>
              {canReorder && (
                <button type="button" className="shelf-handle" aria-label={`Reorder ${course.name}`}
                  aria-expanded={options === course.id} aria-controls={`shelf-order-${course.id}`}
                  onPointerDown={(event) => start(event, course.id)} onPointerMove={move}
                  onPointerUp={(event) => finish(event, true)} onPointerCancel={(event) => finish(event, false)}
                  onLostPointerCapture={(event) => finish(event, false)}
                  onClick={(event) => {
                    if (event.detail && suppressClick.current) { suppressClick.current = false; return; }
                    setOptions((open) => open === course.id ? undefined : course.id);
                  }}
                >
                  <svg aria-hidden="true" width="16" height="20" viewBox="0 0 16 20" fill="currentColor">
                    {[5, 10, 15].flatMap((y) => [5, 11].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" />))}
                  </svg>
                </button>
              )}
              {canReorder && (
                <div className="shelf-move-options" id={`shelf-order-${course.id}`} hidden={options !== course.id}
                  role="group" aria-label={`Move options for ${course.name}`}>
                  <button type="button" aria-label={`Move ${course.name} earlier`} disabled={index === 0}
                    onClick={() => void reorder(course.id, courses[index - 1].id)}>Move earlier</button>
                  <button type="button" aria-label={`Move ${course.name} later`} disabled={index === courses.length - 1}
                    onClick={() => void reorder(course.id, courses[index + 1].id)}>Move later</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {canReorder && <p className="shelf-reorder-status sr-only" role="status">{status}</p>}
    </>
  );
}
