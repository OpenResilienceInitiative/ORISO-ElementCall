/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC } from "react";
import { useTranslation } from "react-i18next";
import { InlineSpinner, Text } from "@vector-im/compound-web";

import styles from "./KeyExchangeNotice.module.css";

/** The small "new keys are on their way" line over the call. */
export const KeyExchangeNotice: FC<{ show: boolean }> = ({ show }) => {
  const { t } = useTranslation();
  // The live region stays mounted, so screen readers announce the text.
  return (
    <div className={styles.region} role="status">
      {show && (
        <div className={styles.notice}>
          <InlineSpinner size={16} />
          <Text as="span" size="sm">
            {t("oriso.key_exchange")}
          </Text>
        </div>
      )}
    </div>
  );
};
