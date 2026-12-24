import { useState, useEffect, Fragment } from 'react';
import { Link } from 'react-router-dom';

import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

// Redux
import { useDispatch, useSelector } from 'react-redux';
import { State } from '../../../store/reducers';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../../store';

// Typescript
import { AppCategory } from '../../../interfaces';

// UI
import { Message, Table } from '../../UI';
import { TableActions } from '../../Actions/TableActions';

interface SortableAppCategoryRowProps {
  category: AppCategory;
  appCount: number;
  deleteHandler: (id: number, name: string) => void;
  updateHandler: (id: number) => void;
  pinHandler: (id: number) => void;
  changeVisibility: (id: number) => void;
}

const SortableAppCategoryRow = ({
  category,
  appCount,
  deleteHandler,
  updateHandler,
  pinHandler,
  changeVisibility,
}: SortableAppCategoryRowProps) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: category.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    border: isDragging ? '1px solid var(--color-accent)' : 'none',
    borderRadius: '4px',
  };

  return (
    <tr ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <td style={{ width: '250px' }}>{category.name}</td>
      <td style={{ width: '150px' }}>{appCount}</td>
      <td style={{ width: '200px' }}>
        {category.isPublic ? 'Visible' : 'Hidden'}
      </td>
      {!isDragging && (
        <TableActions
          entity={category}
          deleteHandler={deleteHandler}
          updateHandler={updateHandler}
          pinHanlder={pinHandler}
          changeVisibilty={changeVisibility}
        />
      )}
    </tr>
  );
};

interface Props {
  openCategoryFormForUpdating: (category: AppCategory) => void;
}

export const AppCategoryTable = ({
  openCategoryFormForUpdating,
}: Props): JSX.Element => {
  const config = useSelector((state: State) => state.config.config);
  const apps = useSelector((state: State) => state.apps.apps);
  const appCategories = useSelector((state: State) => state.apps.appCategories);

  const dispatch = useDispatch();
  const {
    pinAppCategory,
    deleteAppCategory,
    createNotification,
    reorderAppCategories,
    updateAppCategory,
  } = bindActionCreators(actionCreators, dispatch);

  const [localCategories, setLocalCategories] = useState<AppCategory[]>([]);

  useEffect(() => {
    setLocalCategories([...appCategories]);
  }, [appCategories]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    if (config.useOrdering !== 'orderId') {
      createNotification({
        title: 'Error',
        message: 'Custom order is disabled',
      });
      return;
    }

    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = localCategories.findIndex((c) => c.id === active.id);
      const newIndex = localCategories.findIndex((c) => c.id === over.id);

      const reordered = arrayMove(localCategories, oldIndex, newIndex);

      setLocalCategories(reordered);
      reorderAppCategories(reordered);
    }
  };

  const deleteCategoryHandler = (id: number, name: string) => {
    const proceed = window.confirm(
      `Are you sure you want to delete ${name}? Apps in this category will become uncategorized.`
    );
    if (proceed) deleteAppCategory(id);
  };

  const updateCategoryHandler = (id: number) => {
    const category = appCategories.find((c) => c.id === id);
    if (category) openCategoryFormForUpdating(category);
  };

  const pinCategoryHandler = (id: number) => {
    const category = appCategories.find((c) => c.id === id);
    if (category) pinAppCategory(category);
  };

  const changeCategoryVisibilityHandler = (id: number) => {
    const category = appCategories.find((c) => c.id === id);
    if (category) {
      updateAppCategory(id, { ...category, isPublic: !category.isPublic });
    }
  };

  return (
    <Fragment>
      <Message isPrimary={false}>
        {config.useOrdering === 'orderId' ? (
          <p>You can drag and drop single rows to reorder application categories</p>
        ) : (
          <p>
            Custom order is disabled. You can change it in the{' '}
            <Link to="/settings/general">settings</Link>
          </p>
        )}
      </Message>

      {!localCategories.length ? (
        <Message isPrimary={false}>
          No application categories yet. Click &ldquo;Add Category&rdquo; to create one.
        </Message>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <Table headers={['Name', 'Apps', 'Visibility', 'Actions']}>
            <SortableContext
              items={localCategories.map((c) => c.id)}
              strategy={verticalListSortingStrategy}
            >
              {localCategories.map((category) => (
                <SortableAppCategoryRow
                  key={category.id}
                  category={category}
                  appCount={
                    apps.filter((a) => a.categoryId === category.id).length
                  }
                  deleteHandler={deleteCategoryHandler}
                  updateHandler={updateCategoryHandler}
                  pinHandler={pinCategoryHandler}
                  changeVisibility={changeCategoryVisibilityHandler}
                />
              ))}
            </SortableContext>
          </Table>
        </DndContext>
      )}
    </Fragment>
  );
};
