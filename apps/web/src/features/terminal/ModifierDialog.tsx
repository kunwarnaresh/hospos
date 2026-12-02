import { zonePrice } from '@hospos/domain';
import { formatMoney, type Id, type MenuItem, type ModifierOption } from '@hospos/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';

interface Props {
  item: MenuItem;
  options: ModifierOption[];
  basePricePaise: number;
  priceMultiplier: number;
  currency: string;
  onClose: () => void;
  onAdd: (optionIds: Id[], quantity: number) => boolean;
}

export function ModifierDialog({ item, options, basePricePaise, priceMultiplier, currency, onClose, onAdd }: Props) {
  const [chosen, setChosen] = useState<Id[]>(() => options.filter((o) => o.isDefault).map((o) => o.id));
  const [quantity, setQuantity] = useState(1);
  const groups = [...new Set(options.map((o) => o.groupName))].map((name) => ({
    name, options: options.filter((o) => o.groupName === name),
  }));
  const missing = groups.some((g) =>
    g.options[0]!.selectionType === 'SINGLE_MANDATORY' && !g.options.some((o) => chosen.includes(o.id)));
  const delta = options.filter((o) => chosen.includes(o.id)).reduce((a, o) => a + o.priceDeltaPaise, 0);
  const unit = zonePrice(item.basePricePaise + delta, priceMultiplier);

  const toggle = (option: ModifierOption, groupOptions: ModifierOption[]) => {
    if (option.selectionType === 'SINGLE_MANDATORY') {
      const siblings = new Set(groupOptions.map((o) => o.id));
      setChosen([...chosen.filter((id) => !siblings.has(id)), option.id]);
    } else {
      setChosen(chosen.includes(option.id) ? chosen.filter((id) => id !== option.id) : [...chosen, option.id]);
    }
  };

  return (
    <Modal open onClose={onClose} title={item.name} description={`From ${formatMoney(basePricePaise, currency)}`}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!missing && onAdd(chosen, quantity)) onClose();
        }}
      >
        {groups.map((group) => (
          <fieldset key={group.name}>
            <legend className="mb-1 text-sm font-bold text-muted">
              {group.name} {group.options[0]!.selectionType === 'SINGLE_MANDATORY' ? '(choose one)' : '(optional)'}
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {group.options.map((o) => (
                <Button key={o.id} size="lg" className="justify-between" active={chosen.includes(o.id)} onClick={() => toggle(o, group.options)}>
                  <span>{o.optionName}</span>
                  {o.priceDeltaPaise !== 0 && (
                    <span className="text-xs">{o.priceDeltaPaise > 0 ? '+' : '−'}{formatMoney(Math.abs(o.priceDeltaPaise), currency)}</span>
                  )}
                </Button>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="flex items-center gap-3">
          <Button size="icon" aria-label="Decrease quantity" disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}>−</Button>
          <output className="w-8 text-center text-xl font-bold">{quantity}</output>
          <Button size="icon" aria-label="Increase quantity" onClick={() => setQuantity(quantity + 1)}>+</Button>
          <Button type="submit" variant="primary" size="lg" className="flex-1" disabled={missing}>
            Add {formatMoney(unit * quantity, currency)}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
