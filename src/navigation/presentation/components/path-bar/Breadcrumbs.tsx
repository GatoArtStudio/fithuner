import { useMemo } from "react";
import { Icon } from "../../../../shared/icons/Icon";
import { buildBreadcrumbs, type Breadcrumb, type ConnectionNameOf } from "../../../domain/services/breadcrumbs";
import { useNavigation } from "../../context/NavigationContext";
import { useBreadcrumbFit } from "./useBreadcrumbFit";
import styles from "./Breadcrumbs.module.css";

interface BreadcrumbsProps {
  currentPath: string | null;
  label?: string;
  connectionNameOf?: ConnectionNameOf;
  onStartEditing: () => void;
}

const CHEVRON_SIZE_PX = 14;

function Separator() {
  return <Icon name="chevron" size={CHEVRON_SIZE_PX} className={styles.separator} />;
}

export function Breadcrumbs({ currentPath, label, connectionNameOf, onStartEditing }: BreadcrumbsProps) {
  const navigateTo = useNavigation((state) => state.navigateTo);
  const breadcrumbs = useMemo(
    () => (currentPath === null ? [] : buildBreadcrumbs(currentPath, connectionNameOf)),
    [currentPath, connectionNameOf],
  );
  const { setBar, setMeasureRow, firstVisibleIndex } = useBreadcrumbFit(currentPath ?? "");
  const hasCrumbs = label === undefined;

  return (
    <nav className={styles.bar} aria-label="Path" ref={setBar}>
      {hasCrumbs ? (
        <>
          <ol className={styles.crumbs}>
            {firstVisibleIndex > 0 && (
              <li className={styles.crumb}>
                <button
                  type="button"
                  className={styles.segment}
                  aria-label="Show the full path"
                  onClick={onStartEditing}
                >
                  …
                </button>
              </li>
            )}
            {breadcrumbs.slice(firstVisibleIndex).map((breadcrumb, offset) => {
              const index = firstVisibleIndex + offset;
              return (
                <li key={breadcrumb.path} className={styles.crumb}>
                  {index > 0 && <Separator />}
                  <button
                    type="button"
                    className={styles.segment}
                    data-drop-path={breadcrumb.path}
                    aria-current={index === breadcrumbs.length - 1 ? "page" : undefined}
                    onClick={() => navigateTo(breadcrumb.path)}
                  >
                    {breadcrumb.label}
                  </button>
                </li>
              );
            })}
          </ol>
          <ol className={styles.measure} aria-hidden="true" ref={setMeasureRow}>
            <li className={styles.crumb}>
              <span className={styles.segment}>…</span>
            </li>
            {breadcrumbs.map((breadcrumb, index) => (
              <MeasuredBreadcrumb
                key={breadcrumb.path}
                breadcrumb={breadcrumb}
                hasSeparator={index > 0}
                isCurrent={index === breadcrumbs.length - 1}
              />
            ))}
          </ol>
        </>
      ) : (
        <span className={styles.label}>{label}</span>
      )}
      <div className={styles.emptyArea} onClick={onStartEditing} />
    </nav>
  );
}

interface MeasuredBreadcrumbProps {
  breadcrumb: Breadcrumb;
  hasSeparator: boolean;
  isCurrent: boolean;
}

function MeasuredBreadcrumb({ breadcrumb, hasSeparator, isCurrent }: MeasuredBreadcrumbProps) {
  return (
    <li className={styles.crumb}>
      {hasSeparator && <Separator />}
      <span className={`${styles.segment} ${isCurrent ? styles.current : ""}`}>{breadcrumb.label}</span>
    </li>
  );
}
