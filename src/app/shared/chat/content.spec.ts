import { content, encodeMessage } from './content';

describe('Chat message compatibility', () => {
  it('keeps legacy messages readable', () => {
    expect(content('See you at noon')).toEqual({ label: 'See you at noon' });
  });
  it('round-trips one address and encodes it as a Maps query', () => {
    const address = 'A & B #3, თბილისი';
    const saved = encodeMessage(address, 'spot');
    const card = content(saved);
    expect(card.address).toBe(address);
    expect(new URL(card.url!).searchParams.get('query')).toBe(address);
  });
  it('does not interpret a typed message as a meeting card', () => {
    const typed = encodeMessage('Town', 'spot');
    expect(content(encodeMessage(typed, 'text'))).toEqual({ label: typed });
  });
});
