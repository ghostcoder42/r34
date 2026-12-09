import * as React from 'react';

import type { OptionType } from '@/components/ui';
import { Options, useModal } from '@/components/ui';
import type { TxKeyPath } from '@/lib';
import { useTranslate } from '@/lib/i18n';

import { Item } from './item';

type Props<V extends string> = {
  text: TxKeyPath;
  /** The choices, in the order the sheet lists them. */
  options: readonly (readonly [value: V, label: TxKeyPath])[];
  value: V;
  onChange: (value: V) => void;
  testID?: string;
};

/** A settings row whose value is one of a few choices, picked from a sheet. */
export function ChoiceItem<V extends string>({ text, options, value, onChange, testID }: Props<V>) {
  const t = useTranslate();
  const modal = useModal();

  const sheetOptions = React.useMemo(
    () => options.map(([option, label]) => ({ value: option, label: t(label) })),
    [options, t]
  );

  const onSelect = React.useCallback(
    (option: OptionType) => {
      onChange(option.value as V);
      modal.dismiss();
    },
    [onChange, modal]
  );

  const label = sheetOptions.find((option) => option.value === value)?.label;

  return (
    <>
      <Item text={text} value={label} onPress={modal.present} testID={testID} />
      <Options
        ref={modal.ref}
        options={sheetOptions}
        onSelect={onSelect}
        value={value}
        testID={testID}
      />
    </>
  );
}
