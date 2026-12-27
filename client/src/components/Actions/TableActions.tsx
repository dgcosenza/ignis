import { Icon } from '../UI';
import classes from './TableActions.module.css';

interface Entity {
  id: number;
  name: string;
  isPinned?: boolean;
  isPublic: boolean;
  statusCheckEnabled?: boolean;
}

interface Props {
  entity: Entity;
  deleteHandler: (id: number, name: string) => void;
  updateHandler: (id: number) => void;
  pinHanlder?: (id: number) => void;
  changeVisibilty: (id: number) => void;
  showPin?: boolean;
  // Apps-only: toggle health-check monitoring. Bookmarks have no status, so the
  // action only renders when a handler is provided.
  statusHandler?: (id: number) => void;
  showStatus?: boolean;
}

export const TableActions = (props: Props): JSX.Element => {
  const {
    entity,
    deleteHandler,
    updateHandler,
    pinHanlder,
    changeVisibilty,
    showPin = true,
    statusHandler,
    showStatus = false,
  } = props;

  const _pinHandler = pinHanlder || function () {};
  const _statusHandler = statusHandler || function () {};

  return (
    <td className={classes.TableActionsCell}>
      <div className={classes.TableActions}>
        {/* DELETE */}
        <button
          type="button"
          className={classes.TableAction}
          onClick={() => deleteHandler(entity.id, entity.name)}
          aria-label={`Delete ${entity.name}`}
          title={`Delete ${entity.name}`}
        >
          <Icon icon="mdiDelete" />
        </button>

        {/* UPDATE */}
        <button
          type="button"
          className={classes.TableAction}
          onClick={() => updateHandler(entity.id)}
          aria-label={`Edit ${entity.name}`}
          title={`Edit ${entity.name}`}
        >
          <Icon icon="mdiPencil" />
        </button>

        {/* PIN */}
        {showPin && (
          <button
            type="button"
            className={classes.TableAction}
            onClick={() => _pinHandler(entity.id)}
            aria-label={
              entity.isPinned ? `Unpin ${entity.name}` : `Pin ${entity.name}`
            }
            title={entity.isPinned ? `Unpin ${entity.name}` : `Pin ${entity.name}`}
          >
            {entity.isPinned ? (
              <Icon icon="mdiPinOff" color="var(--color-accent)" />
            ) : (
              <Icon icon="mdiPin" />
            )}
          </button>
        )}

        {/* VISIBILITY */}
        <button
          type="button"
          className={classes.TableAction}
          onClick={() => changeVisibilty(entity.id)}
          aria-label={
            entity.isPublic
              ? `Hide ${entity.name} from guests`
              : `Make ${entity.name} visible to guests`
          }
          title={entity.isPublic ? 'Hide from guests' : 'Make visible to guests'}
        >
          {entity.isPublic ? (
            <Icon icon="mdiEyeOff" color="var(--color-accent)" />
          ) : (
            <Icon icon="mdiEye" />
          )}
        </button>

        {/* STATUS MONITORING (health check) for apps only */}
        {showStatus && (
          <button
            type="button"
            className={classes.TableAction}
            onClick={() => _statusHandler(entity.id)}
            aria-label={`Toggle status monitoring for ${entity.name} (currently ${
              entity.statusCheckEnabled ? 'on' : 'off'
            })`}
            title={`Status monitoring: ${
              entity.statusCheckEnabled ? 'on' : 'off'
            }`}
          >
            {entity.statusCheckEnabled ? (
              <Icon icon="mdiHeartPulse" color="var(--color-accent)" />
            ) : (
              <Icon icon="mdiHeartPulse" />
            )}
          </button>
        )}
      </div>
    </td>
  );
};
