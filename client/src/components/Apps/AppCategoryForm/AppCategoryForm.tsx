import { ChangeEvent, FormEvent, useEffect, useState } from 'react';

// Redux
import { useDispatch } from 'react-redux';
import { bindActionCreators } from 'redux';
import { actionCreators } from '../../../store';

// Typescript
import { AppCategory, NewAppCategory } from '../../../interfaces';

// UI
import { ModalForm, InputGroup, Button } from '../../UI';

// Utils
import { inputHandler, newAppCategoryTemplate } from '../../../utility';

interface Props {
  modalHandler: () => void;
  category?: AppCategory | null;
}

export const AppCategoryForm = ({
  category,
  modalHandler,
}: Props): JSX.Element => {
  const dispatch = useDispatch();
  const { addAppCategory, updateAppCategory, setEditAppCategory } =
    bindActionCreators(actionCreators, dispatch);

  const [formData, setFormData] = useState<NewAppCategory>(
    newAppCategoryTemplate
  );

  useEffect(() => {
    if (category) {
      setFormData({
        name: category.name,
        isPublic: !!category.isPublic,
      });
    } else {
      setFormData(newAppCategoryTemplate);
    }
  }, [category]);

  const inputChangeHandler = (
    e: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
    options?: { isNumber?: boolean; isBool?: boolean }
  ) => {
    inputHandler<NewAppCategory>({
      e,
      options,
      setStateHandler: setFormData,
      state: formData,
    });
  };

  const formSubmitHandler = (e: FormEvent): void => {
    e.preventDefault();

    if (!category) {
      addAppCategory(formData);
    } else {
      updateAppCategory(category.id, formData);
      modalHandler();
    }

    setFormData(newAppCategoryTemplate);
    setEditAppCategory(null);
  };

  return (
    <ModalForm modalHandler={modalHandler} formHandler={formSubmitHandler}>
      <InputGroup>
        <label htmlFor="appCategoryName">Category Name</label>
        <input
          type="text"
          name="name"
          id="appCategoryName"
          placeholder="WAN / LAN"
          required
          value={formData.name}
          onChange={(e) => inputChangeHandler(e)}
        />
      </InputGroup>

      <InputGroup>
        <label htmlFor="appCategoryIsPublic">Category visibility</label>
        <select
          id="appCategoryIsPublic"
          name="isPublic"
          value={formData.isPublic ? 1 : 0}
          onChange={(e) => inputChangeHandler(e, { isBool: true })}
        >
          <option value={1}>Visible (anyone can access it)</option>
          <option value={0}>Hidden (authentication required)</option>
        </select>
      </InputGroup>

      <Button>{category ? 'Update category' : 'Add new category'}</Button>
    </ModalForm>
  );
};
