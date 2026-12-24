import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

// Redux
import { useDispatch, useSelector } from 'react-redux';

// Typescript
import { App, AppCategory } from '../../interfaces';

// CSS
import classes from './Apps.module.css';

// UI
import { Headline, Spinner, ActionButton, Modal, Container } from '../UI';

// Subcomponents
import { AppGrid } from './AppGrid/AppGrid';
import { AppForm } from './AppForm/AppForm';
import { AppTable } from './AppTable/AppTable';
import { AppCategoryForm } from './AppCategoryForm/AppCategoryForm';
import { AppCategoryTable } from './AppCategoryTable/AppCategoryTable';

// Utils
import { State } from '../../store/reducers';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../store';

interface Props {
  searching: boolean;
}

enum AppsModalType {
  app,
  category,
}

enum AppsViewMode {
  grid,
  appsTable,
  categoriesTable,
}

export const Apps = (props: Props): JSX.Element => {
  // Get Redux state
  const apps = useSelector((state: State) => state.apps.apps);
  const loading = useSelector((state: State) => state.apps.loading);
  const appCategories = useSelector((state: State) => state.apps.appCategories);
  const appCategoriesLoading = useSelector(
    (state: State) => state.apps.appCategoriesLoading
  );
  const appCategoryInEdit = useSelector(
    (state: State) => state.apps.appCategoryInEdit
  );
  const isAuthenticated = useSelector(
    (state: State) => state.auth.isAuthenticated
  );

  // Get Redux action creators
  const dispatch = useDispatch();
  const { getApps, getAppCategories, setEditApp, setEditAppCategory } =
    bindActionCreators(actionCreators, dispatch);

  // Load apps and categories if not yet loaded
  useEffect(() => {
    if (!apps.length) {
      getApps();
    }
    if (appCategoriesLoading) {
      getAppCategories();
    }
  }, []);

  // Form & view state
  const [modalIsOpen, setModalIsOpen] = useState(false);
  const [modalType, setModalType] = useState<AppsModalType>(AppsModalType.app);
  const [viewMode, setViewMode] = useState<AppsViewMode>(AppsViewMode.grid);

  // Observe if user is authenticated -> set default view if not
  useEffect(() => {
    if (!isAuthenticated) {
      setViewMode(AppsViewMode.grid);
      setModalIsOpen(false);
    }
  }, [isAuthenticated]);

  // Form actions
  const toggleModal = (): void => {
    setModalIsOpen(!modalIsOpen);
  };

  const toggleViewMode = (mode: AppsViewMode): void => {
    setViewMode((current) =>
      current === mode ? AppsViewMode.grid : mode
    );
  };

  const openFormForUpdating = (app: App): void => {
    setEditApp(app);
    setModalType(AppsModalType.app);
    setModalIsOpen(true);
  };

  const openCategoryFormForUpdating = (category: AppCategory): void => {
    setEditAppCategory(category);
    setModalType(AppsModalType.category);
    setModalIsOpen(true);
  };

  return (
    <Container>
      <Modal isOpen={modalIsOpen} setIsOpen={setModalIsOpen}>
        {modalType === AppsModalType.app ? (
          <AppForm modalHandler={toggleModal} />
        ) : (
          <AppCategoryForm
            modalHandler={toggleModal}
            category={appCategoryInEdit}
          />
        )}
      </Modal>

      <Headline
        title="All Applications"
        subtitle={<Link to="/">Go back</Link>}
      />

      {isAuthenticated && (
        <div className={classes.ActionsContainer}>
          <ActionButton
            name="Add App"
            icon="mdiPlusBox"
            handler={() => {
              setEditApp(null);
              setModalType(AppsModalType.app);
              toggleModal();
            }}
          />
          <ActionButton
            name="Add Category"
            icon="mdiPlusBox"
            handler={() => {
              setEditAppCategory(null);
              setModalType(AppsModalType.category);
              toggleModal();
            }}
          />
          <ActionButton
            name="Edit Apps"
            icon="mdiPencil"
            handler={() => toggleViewMode(AppsViewMode.appsTable)}
          />
          <ActionButton
            name="Edit Categories"
            icon="mdiPencil"
            handler={() => toggleViewMode(AppsViewMode.categoriesTable)}
          />
        </div>
      )}

      <div className={classes.Apps}>
        {loading || appCategoriesLoading ? (
          <Spinner />
        ) : viewMode === AppsViewMode.grid ? (
          <AppGrid
            apps={apps}
            appCategories={appCategories}
            searching={props.searching}
          />
        ) : viewMode === AppsViewMode.appsTable ? (
          <AppTable openFormForUpdating={openFormForUpdating} />
        ) : (
          <AppCategoryTable
            openCategoryFormForUpdating={openCategoryFormForUpdating}
          />
        )}
      </div>
    </Container>
  );
};
