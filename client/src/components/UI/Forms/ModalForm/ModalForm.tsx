import { ReactNode, SyntheticEvent } from 'react';

import classes from './ModalForm.module.css';
import { Icon } from '../..';

interface ComponentProps {
  children: ReactNode;
  modalHandler?: () => void;
  formHandler: (e: SyntheticEvent<HTMLFormElement>) => void;
}

export const ModalForm = (props: ComponentProps): JSX.Element => {
  const _modalHandler = (): void => {
    if (props.modalHandler) {
      props.modalHandler();
    }
  };

  return (
    <div className={classes.ModalForm}>
      <button
        type="button"
        className={classes.ModalFormIcon}
        onClick={_modalHandler}
        aria-label="Close modal"
      >
        <Icon icon="mdiClose" />
      </button>
      <form onSubmit={(e) => props.formHandler(e)}>{props.children}</form>
    </div>
  );
};
