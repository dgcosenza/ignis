import { useState, useEffect, ChangeEvent, SyntheticEvent } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { NewApp } from '../../../interfaces';

import classes from './AppForm.module.css';

import { ModalForm, InputGroup, Button, DashboardIconPicker } from '../../UI';
import { inputHandler, newAppTemplate } from '../../../utility';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../../store';
import { State } from '../../../store/reducers';

interface Props {
  modalHandler: () => void;
}

export const AppForm = ({ modalHandler }: Props): JSX.Element => {
  const appInUpdate = useSelector((state: State) => state.apps.appInUpdate);
  const appCategories = useSelector((state: State) => state.apps.appCategories);

  const dispatch = useDispatch();
  const { addApp, updateApp, setEditApp, createNotification } =
    bindActionCreators(actionCreators, dispatch);

  const [useCustomIcon, toggleUseCustomIcon] = useState<boolean>(false);
  const [customIcon, setCustomIcon] = useState<File | null>(null);
  const [showPicker, setShowPicker] = useState<boolean>(false);
  const [formData, setFormData] = useState<NewApp>(newAppTemplate);

  useEffect(() => {
    if (appInUpdate) {
      setFormData({
        ...newAppTemplate,
        ...appInUpdate,
        categoryId: appInUpdate.categoryId ?? null,
      });
    } else {
      setFormData(newAppTemplate);
    }
  }, [appInUpdate]);

  const inputChangeHandler = (
    e: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
    options?: { isNumber?: boolean; isBool?: boolean }
  ) => {
    inputHandler<NewApp>({
      e,
      options,
      setStateHandler: setFormData,
      state: formData,
    });
  };

  const fileChangeHandler = (e: ChangeEvent<HTMLInputElement>): void => {
    if (e.target.files) {
      setCustomIcon(e.target.files[0]);
    }
  };

  const formSubmitHandler = (e: SyntheticEvent<HTMLFormElement>): void => {
    e.preventDefault();

    for (let field of ['name', 'url', 'icon'] as const) {
      if (/^ +$/.test(formData[field])) {
        createNotification({
          title: 'Error',
          message: `Field cannot be empty: ${field}`,
        });

        return;
      }
    }

    const createFormData = (): FormData => {
      const data = new FormData();

      if (customIcon) {
        data.append('icon', customIcon);
      }

      data.append('name', formData.name);
      data.append('description', formData.description);
      data.append('url', formData.url);
      data.append('isPublic', `${formData.isPublic ? 1 : 0}`);
      data.append('statusCheckEnabled', `${formData.statusCheckEnabled ? 1 : 0}`);
      data.append('statusCheckUrl', formData.statusCheckUrl || '');
      data.append(
        'categoryId',
        formData.categoryId !== null && formData.categoryId !== undefined
          ? `${formData.categoryId}`
          : ''
      );

      return data;
    };

    if (!appInUpdate) {
      if (customIcon) {
        const data = createFormData();
        addApp(data);
      } else {
        addApp(formData);
      }
    } else {
      if (customIcon) {
        const data = createFormData();
        updateApp(appInUpdate.id, data);
      } else {
        updateApp(appInUpdate.id, formData);
        modalHandler();
      }
    }

    setFormData(newAppTemplate);
    setEditApp(null);
  };

  return (
    <ModalForm modalHandler={modalHandler} formHandler={formSubmitHandler}>
      {/* NAME */}
      <InputGroup>
        <label htmlFor="name">App name</label>
        <input
          type="text"
          name="name"
          id="name"
          placeholder="Bookstack"
          required
          value={formData.name}
          onChange={(e) => inputChangeHandler(e)}
        />
      </InputGroup>

      {/* URL */}
      <InputGroup>
        <label htmlFor="url">App URL</label>
        <input
          type="text"
          name="url"
          id="url"
          placeholder="bookstack.example.com"
          required
          value={formData.url}
          onChange={(e) => inputChangeHandler(e)}
        />
      </InputGroup>

      {/* DESCRIPTION */}
      <InputGroup>
        <label htmlFor="description">App description</label>
        <input
          type="text"
          name="description"
          id="description"
          placeholder="My self-hosted app"
          value={formData.description}
          onChange={(e) => inputChangeHandler(e)}
        />
        <span>
          Optional - If description is not set, app URL will be displayed
        </span>
      </InputGroup>

      {/* CATEGORY */}
      <InputGroup>
        <label htmlFor="categoryId">App category</label>
        <select
          id="categoryId"
          name="categoryId"
          value={formData.categoryId ?? ''}
          onChange={(e) => {
            const raw = e.target.value;
            setFormData({
              ...formData,
              categoryId: raw === '' ? null : parseInt(raw, 10),
            });
          }}
        >
          <option value="">None (Uncategorized)</option>
          {appCategories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </InputGroup>

      {/* ICON */}
      {!useCustomIcon ? (
        // use mdi icon
        <InputGroup>
          <label htmlFor="icon">App icon</label>
          <input
            type="text"
            name="icon"
            id="icon"
            placeholder="book-open-outline"
            required
            value={formData.icon}
            onChange={(e) => inputChangeHandler(e)}
          />
          <span>
            Use an MDI name, an image URL, or <code>dashboard:&lt;name&gt;</code>{' '}
            for an app logo (e.g. <code>dashboard:plex</code>).
            <a
              href="https://pictogrammers.com/library/mdi/"
              target="_blank"
              rel="noopener noreferrer"
            >
              {' '}
              MDI reference
            </a>
          </span>
          <button
            type="button"
            onClick={() => toggleUseCustomIcon(!useCustomIcon)}
            className={classes.Switch}
          >
            Switch to custom icon upload
          </button>
          <button
            type="button"
            onClick={() => setShowPicker(!showPicker)}
            className={classes.Switch}
          >
            {showPicker ? 'Hide app logo browser' : 'Browse app logos'}
          </button>
          {showPicker && (
            <DashboardIconPicker
              onSelect={(slug) => {
                setFormData({ ...formData, icon: `dashboard:${slug}` });
                setShowPicker(false);
              }}
            />
          )}
        </InputGroup>
      ) : (
        // upload custom icon
        <InputGroup>
          <label htmlFor="icon">App Icon</label>
          <input
            type="file"
            name="icon"
            id="icon"
            required
            onChange={(e) => fileChangeHandler(e)}
            accept=".jpg,.jpeg,.png,.svg,.ico"
          />
          <button
            type="button"
            onClick={() => {
              setCustomIcon(null);
              toggleUseCustomIcon(!useCustomIcon);
            }}
            className={classes.Switch}
          >
            Switch to MDI
          </button>
        </InputGroup>
      )}

      {/* HEALTH CHECK */}
      <InputGroup>
        <label htmlFor="statusCheckEnabled">Health check</label>
        <select
          id="statusCheckEnabled"
          name="statusCheckEnabled"
          value={formData.statusCheckEnabled ? 1 : 0}
          onChange={(e) => inputChangeHandler(e, { isBool: true })}
        >
          <option value={0}>Disabled</option>
          <option value={1}>Enabled (show up/down status)</option>
        </select>
      </InputGroup>

      {formData.statusCheckEnabled && (
        <InputGroup>
          <label htmlFor="statusCheckUrl">Status URL (optional)</label>
          <input
            type="text"
            name="statusCheckUrl"
            id="statusCheckUrl"
            placeholder="Defaults to the app URL"
            value={formData.statusCheckUrl}
            onChange={(e) => inputChangeHandler(e)}
          />
          <span>Optional - reachability is checked here instead of the app URL.</span>
        </InputGroup>
      )}

      {/* VISIBILITY */}
      <InputGroup>
        <label htmlFor="isPublic">App visibility</label>
        <select
          id="isPublic"
          name="isPublic"
          value={formData.isPublic ? 1 : 0}
          onChange={(e) => inputChangeHandler(e, { isBool: true })}
        >
          <option value={1}>Visible (anyone can access it)</option>
          <option value={0}>Hidden (authentication required)</option>
        </select>
      </InputGroup>

      {!appInUpdate ? (
        <Button>Add new application</Button>
      ) : (
        <Button>Update application</Button>
      )}
    </ModalForm>
  );
};
