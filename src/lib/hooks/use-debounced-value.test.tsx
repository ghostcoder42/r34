import { act, cleanup, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { useDebouncedValue } from './use-debounced-value';

afterEach(cleanup);

// Long enough that the rerenders below always finish well inside it.
const DELAY = 300;
const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

function Probe({ value }: { value: string }) {
  const settled = useDebouncedValue(value, DELAY);
  return <Text testID="value">{settled}</Text>;
}

describe('useDebouncedValue', () => {
  it('gives the first value at once', async () => {
    const { getByTestId } = await render(<Probe value="first" />);

    expect(getByTestId('value')).toHaveTextContent('first');
  });

  it('holds a new value back until the input has settled', async () => {
    const { getByTestId, rerender } = await render(<Probe value="first" />);
    await rerender(<Probe value="fi" />);
    await rerender(<Probe value="firs" />);

    // Not yet: the last change was just made.
    expect(getByTestId('value')).toHaveTextContent('first');

    await wait(DELAY * 2);

    expect(getByTestId('value')).toHaveTextContent('firs');
  });

  it('gives the last value, not one per change', async () => {
    const { getByTestId, rerender } = await render(<Probe value="a" />);
    await rerender(<Probe value="ab" />);
    await wait(DELAY * 2);

    expect(getByTestId('value')).toHaveTextContent('ab');

    await rerender(<Probe value="abc" />);
    await wait(DELAY * 2);

    expect(getByTestId('value')).toHaveTextContent('abc');
  });
});
