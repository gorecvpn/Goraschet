"use client";

import { useEffect, useState } from "react";
import { Badge, Card } from "@/components/ui";
import { isSoundEnabled, playSuccessSound, setSoundEnabled, triggerHaptic } from "@/lib/pwaFeedback";

export function SoundFeedbackCard() {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    setEnabled(isSoundEnabled());
  }, []);

  const toggle = () => {
    const next = !enabled;
    setEnabled(next);
    setSoundEnabled(next);
    triggerHaptic(10, true);
    if (next) {
      playSuccessSound();
    }
  };

  return (
    <Card
      title="Звук и тактильный отклик"
      actions={<Badge tone={enabled ? "green" : "slate"}>{enabled ? "Включён" : "Выключен"}</Badge>}
    >
      <p className="muted mb-3 text-sm">
        Мягкий звуковой сигнал при принятии оплаты и успешном сохранении данных (работает и без интернета), а также лёгкая вибрация при нажатиях в установленном приложении.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={toggle} className={enabled ? "btn-sec btn-sm" : "btn btn-sm"}>
          {enabled ? "Выключить звук успеха" : "Включить звук успеха"}
        </button>
        {enabled && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(12, true);
              playSuccessSound();
            }}
            className="btn-sec btn-sm"
          >
            Проверить звук
          </button>
        )}
      </div>
    </Card>
  );
}
