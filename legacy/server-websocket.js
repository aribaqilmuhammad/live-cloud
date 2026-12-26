const fs = require('fs');
const path = require('path');
// Baca .env di folder yang sama (YOUTUBE_STREAM_KEY=..., ACCESS_TOKEN=...)
try {
  const envText = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (match) process.env[match[1]] = match[1].endsWith('_NAME') ? match[2].replace(/^"|"$/g, '').trim() : match[2].replace(/^"|"$/g, '').trim().split(/\s+/)[0];
  }
} catch (_) {}
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { WebSocketServer } = require('ws');

const OVERLAY_PNG = path.join(__dirname, 'overlay.png');
const SCENE_PNG = path.join(__dirname, 'scene.png');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch (_) {}
try { fs.writeFileSync(OVERLAY_PNG, Buffer.from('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', 'base64')); } catch (_) {}
try { fs.writeFileSync(SCENE_PNG, Buffer.from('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AAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIQrWyngBQNurUqdPtf7Rv377+/6hateo333zzzTffHDp0aPfu3f/8H5s2bVq3bt2OHTvKeuKlpGbNmmeccUbXrl07d+7cqlWrFi1aNG3atFatWrVq1UpLS/v6668PHjx48ODBr776auvWrRs3btywYcPGjRs3btx45MiRsp47AAAFS2vUqFFZzwEoVeedd95VV1112WWX1axZs6j33bdv34cffrh69eq33357xYoVmZmZid+3TZs2a9asKeojFsn1118/c+bM4iyhQYMGl19++eDBg/v371+7du2i3v3gwYNLly5dtGjRwoULN27cWKT7lofXJ+k55ObmZmdnZ2VlZWZm7tu377PPPvv000/XrVu3atWqDRs2JDndhN13333XXHNNIiNzc3O7d+++bdu2Ep5RfIm81Lt27Tr11FOLtNhBgwZNmzYtkVX71Vdfve6667Kzs4s0pWJK+Sfw1ltvffrpp5Oez/PPP3/hhRcmOHjVqlUXXXRR7DFJv4ZHjx7Nyck5fPjwgQMH9u3bt2PHjm3btq1fv/79999/7733SvS/1Up/9SmhD385f2ig/LAFGALSpUuX+++/v0uXLkkvoVGjRuedd95555130003HTt27MMPP/zJT37yj3/8I4WTLCunnnrqzTffPHLkyCS6N0/dunWHDBkyZMiQSCSyadOmp5566i9/+cuePXtSN81yKi0trWbNmjVr1qxfv37r1q3zf8Y+//zzl156afr06evWrSuJh65Zs+bll1+e+DzHjh17zz33lMRMytzFF1/81FNPJVK/L7/88oQJEyrB3goTJ05MOoDbt29/wQUXpHY+SatatWrVqlVr1qzZoEGD49agQ4cOLVy4cObMmS+//HLK3zKrDxAgxwBDEKpWrfrLX/5y/vz5xanf41SpUuWMM85o3bp1qhZYVpo1a/bggw8uXbp0/Pjxxanf43To0OHOO+9ct27d448/nsLFVjjNmze/4YYblixZ8uyzz7Zr1y7lyx88eHDDhg0THz9mzJiUz6E8GDJkyNNPP51I/c6ZM+e6666rBPUbiUQ6d+7cp0+f5O57/fXXp6WlpXY+JSE9PX3YsGGPP/746tWrx48fn9o5W32AAAlgqPyqV68+derU2267rVo1O30cb8yYMcuXLx8/fnzVqlVLYvk1atQYOXJkvXr1SmLhFcuQIUPefvvtxDc3Jeg73/lOkcZnZGT07NkztXMoc0OHDn3yySdr1KgRd+Ts2bMnTJiQk5NTCrMqHRMnTkziXunp6ePHj0/5ZEpUixYtHnzwwWeeeaZu3bqpWqbVBwiQAIbK7/e///2ll15a1rMod6pXr/7AAw/8+c9/btCgQVnPJRS1a9d+/PHHr7zyylQtsHHjxokfw5mnqF/6y7lLL7106tSpidTvrFmzJk6cWJnqNxKJDBs2rFmzZkW913e+85369euXxHxK2pAhQ55//vkkzuBwIqsPECYBDJXc0KFDr7766rKeRblTp06dF1988bvf/W5ZTyQ4aWlpDzzwQKrOMXPllVdWr169qPcaOXJkIrlYIYwYMeKJJ55I5EV48cUXJ02aVMnqNxKJVKtW7dprry3qvZLbblxOnHvuuf/1X/9V/OVYfYAwCWCozKpVq/brX/+6rGdR7tSsWXPGjBl9+/Yt64kEqmbNmnfddVdKFjV27Ngk7tWwYcPBgwenZAJl6/LLL3/ssccSObTh+eef/5d/+ZejR4+WwqxK3zXXXFOkJOvfv39FP83vhAkTOnXqVMyFBL76AMESwFCZDR8+vCROO1TRPfLII+q3bA0cOPC0004r5kJOPfXUbt26JXffSrAb56hRox599NFE6ve555678cYbK2v9RiKRpk2bjhgxIvHx119/fclNpnRUqVKlmM8i8NUHCJkz4kBlNnr06ESGvf322/PmzXv33Xe3b9++b9++b775pmrVqvXr169fv36TJk1OOeWUTp06dezY8ayzzqoEVw6/8cYbhw8fXqS77N+/f9myZUuXLl2zZs2ePXv27du3f//+9PT0hg0bNmjQoHHjxmeccUaXLl26du2akZFRpYr/WEzI5Zdf/tFHHxVnCePGjUv6voMGDWrSpMnu3buLM4EyNHr06D/96U+JnLltxowZN99887Fjx0phVmVo4sSJL7zwQiIjW7duHb1QWVkp8DKzaWlp9erVy8jIuPjiiydNmpTIX9phw4bddtttSU8j5NUHCJwAhkqratWqcbdzbt269frrr1+1atVxt+fk5OzatWvXrl2bN29euXJl9Ma0tLTOnTv369evX79+AwcOTMlZWI5T4FfDFOrQocPtt9+e+PhNmzbdd999zz///Ilbzw4cOHDgwIHoz4sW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3Lj8t0yaNKmw5Tz55JPF+SNZJn7zm988/fTTSdzR6gMQEcBQuW3fvj2570knatGixQ033DBv3rylS5eOHj06kT2Ky49EDm/+9NNPK9z34DIR3X6V3xdffLF58+YFCxbcc889ifwXyR//+Me33noriYeuXr36yJEjY4+ZM2dOTk5O/ltefvnl4245TpUqVcaMGZPEfMrcvffee+edd5b1LMpMjF2X8+8F3b1797POOqvAYUeOHJk6dWrqZ1ZiduzYMW7cuHvvvTeJ+1p9AKIEMFRy//7v/75mzZoULvD0009/+OGHFy5cWNh3ynKoQYMGccfs378/waV9+umne4suueSrfB599NE77rgjuftefPHFcS/cdeJpe/bt27d48eLY96qIJ7O95557fvOb35T1LMrSCy+8sG/fvgJ/1bFjx7wdd2Nc/eill1768ssvS2RyJWDu3Lnnnntu0tcrtvoARAlgqOSysrK+973vrV+/PrWLPeOMM1577bUiHWBchmrXrh13TGHfpEmVAwcO3HjjjUnv/BxJ4Pw9u3btKvDQ4rgnsz3llFO6d++e9MRK34EDB5555pmynkUZO3z48PTp0wv7bXQjcJMmTWJs9nzkkUdKZGYlY/DgwWvWrLn55ptr1KiRxN2tPgBRAhgqvx07dlx00UWvv/56ahdbrVq13/zmNzfccENqF1sSEvm+ePDgwVKYSZgOHDjw4IMPdu/e/bnnnkt6IY0aNbr44otjj5k9e3aBJ619+eWX805sW5iKtRWrfv36c+bMadOmTVlPpIw9/vjjx44dK/BXQ4YMadWq1fe///2aNWsWOOC99977xz/+UZKzS73GjRvfcccdixYtateuXZHuaPUByCOAIQgHDx4cP3781Vdf/cknn6R2yXfeeWefPn1Su8yUS+TgXlezLCHz58/v2bPn//k//6eY29hHjRoV9z8yZs2aVeDtmZmZeZc2jbH8wq4TWz61bt1aA2/btq2wXYKrVq06adKk6667rrD7loerHyWnU6dO8+bNi3s+5/ysPgB5BDAEZM6cOX369LnhhhuWLl2am5ubkmVWq1btv//7v9PS0lKytBJy6NChuGMq03WPy5VBgwb94x//uOWWW4p54rS4m5g+//zzFStWFPbbwr7c5znppJPibiIrbzRwJGbH3njjjS1atCjwV3v37n3xxRdLbFIlrkmTJs8++2z9+vUTHG/1AcgjgCEs2dnZzz///IgRI84+++xf/epXc+fOLf6uv506dRo6dGhKpldCMjMz444RwCWnfv36t99++wsvvJD0ZvaMjIwePXrEHvO3v/0txn/rvPrqq1lZWbGXEPcgyXJIAy9atGjjxo0F/irG/7k8/fTTcT8PJWTXrl0nFaR58+annXbaFVdc8cADD+zZsyfucjIyMn7+858n8ohWH4D8qpX1BICysWXLlilTpkyZMqVatWpnnnnmOeecc/bZZ/fs2TO5b9Ljx49/5ZVXij+rXbt2nXrqqcVfznE+++yzuGPatWtXtWrVAg+BKz9K6PUpHf379//rX/86cuTIuMcTnui4y7oWKPZGqq+++mrBggWx/6fm4osvbtSoUYU7HVq0gYcPH75t27aSfqzy+Ql87LHH7r777sTHHz169Iknnii5+SQnKyvriy+++OKLLxYtWjR58uSHHnpoyJAhse8yYcKEP/3pT3H/vll9APKzBRhCl5OTs3r16ocffnjixIndunXr1KnT9ddf//TTT+/atSvxhfTu3btKlfL79ySRMEhPTz/jjDNKYTIh692791133VXUe6WlpcW90Oj27dtXrVoVe0zck9nWqFHjiiuuKNLcStShQ4cSXA2jDdy2bduSnlL5NGPGjCLtyfLaa68l8p9iZWjfvn3XXntt3CvYVa9ePe5212BXH4DClN8vrECZ+PLLL2fOnHnrrbeedtppo0ePXr58eSL3atiwYceOHUt6bklbt25dIsPOPffcRIa1a9fuxN0Xn3zyyWJNseLIvwNn06ZNO3ToMGzYsD/+8Y8Jbvm57rrrLrzwwiI9Yt++fVu1ahV7zOzZs+Me1v7aa68dPnw49phydTLbr7/+esSIEYk38EsvvRRmAx88eHDGjBmJj3/sscdKbjKpkpWVlcj/Fg0bNiz2gGBXH4DCCGCgYMeOHVuwYMGwYcN+/etfJzL+5JNPLukpJW316tWJ7Nt86aWXlsJkKpOjR4/u3bt3+fLld9xxR8+ePeOeKjbq97//fZEuZJrIsYU33XTT3ni2b99eq1at2Ms566yzMjIyEp9bSVu/fr0GTsSjjz6a4In9Pv7447feequk55MSixcvjnsCv86dOxd2naeokFcfgAIJYCCO++67b8GCBXGHnXTSSaUwmeR8/fXXa9eujTusb9++Z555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FqRM+X9Dy/8MoXKwrgFlwhZgAAAAgiCAAQAACIIABgAAIAiOAQbKtVatWv32t7+NRCKzZ89+4YUXIpFI1apVJ0+e3LBhw6+++urmm28+evRogXds27btr3/960gk8ve///2BBx447rfp6ekDBw7s0qVLy5Yt69Spk52dvWvXrnXr1r3xxhu7d+8u6iSbNm16+umnd+7cuUWLFg0aNKhXr15WVtbu3bs//vjjBQsW7Nixo6gLbNeu3U9+8pOGDRvm5OQ89thjb7/9dnEeqEuXLj/96U8jkcgzzzzz+uuvN2nSZPDgwd26dWvcuPGRI0f++c9/Llu2bOHChYW9krGdc845/fv3b9euXXp6+v79+9evXz937twtW7YUNv7ENzQRSTzxpJ91jBkOHTp03LhxkUjkrrvu+uijj0580AsuuODaa6+NRCL33Xff6tWrI/k+h1EjR44cOXJk/rtMnDjx8OHDsZ9+hfg81KpVa8CAAd26dWvZsmXdunWPHTuWmZmZmZm5YcOGd999d+PGjceOHTvxXsVZE1u3bj148ODTTjutUaNGhw8f3rZt25IlS5YtW5abm1vYXYr6cEm8Vom/4yl5+5o3bz5o0KAzzzyzUaNGtWrVmjx58qpVq2K/bjEk/acsLS2td+/e/fr1a9u2be3atfP/KejXr9+kSZMikciJc0vurwFAMQlgoII5evTo22+/PWzYsHr16nXv3v2dd94pcFj//v2jPyxatOi4X/Xq1evaa69NT0/Pu6VatWpt27Zt27btxRdf/Mwzz8yfP79IU7rvvvuOuyU9Pb1NmzZt2rS56KKLnn/++Tlz5iS+tB49evzgBz+oWbPm119/PXny5I8//jiFD9StW7cbb7wx77lXr179lFNOOeWUU84+++x77733yJEjic+zRo0aN910U/fu3fNuadKkSZMmTXr37j19+vS4UVckxXziKXzWpa9CfB5at2592223nXTSSflvbNq0adOmTTt06DB06NB77rln7dq1x92rOGtiv379rrvuumrVquXNvHPnzp07d+7Xr9/kyZML/PgVc8VP+aeo+G9fnz59JkyYUKNGjbxb0tLSijqN4k+pZs2at9xyy5lnnpl3S8n9KQAoPrtAAxXP4sWLoz/kVe5xqlWr1rt370gksmfPng8++CD/ry644IIf/vCH+b8EH3fHq6++esCAAamaalpa2pgxY/r165fg+CFDhtx66601a9b88ssv77jjjvy1U/wHateu3c0331zgc+/cufNx26niuvHGG/PXb54qVapcddVVZ5xxRpGWlrS4Tzy1z7qUVYjPQ1pa2k033XRc/cZVnDUxIyNjwoQJefWbX+fOnX/0ox+d2IHFXPFL+VOUyNvXvn37SZMm5a/fSLEDOLkp3XTTTfnrN08p/ykASJAtwEDF8/nnn2/YsKFjx45dunRp2LDh/v37jxtw9tln161bNxKJLFmyJP/+kK1atfr+978fiURyc3NXrly5dOnSf/7zn5mZmbVr127WrNnAgQPPO++8tLS0733ve6tWrfrqq68SnM8XX3yxZs2a999/f/fu3ZmZmYcPH27QoEHLli3PP//8c889NxKJjBkzZvny5Tk5OTEWEv2yOGjQoEgksnHjxj/84Q8nTqCYD3TeeedFIpG33npr4cKFn332WVpaWsuWLUeNGhX9hjpo0KC//e1v2dnZiTzlnj17nn322dGf33nnnddee23r1q25ubnRvVJ79+7dp0+fRJaToOI88RQ+6yRs3br1qquu6tChw+233x6JRGbNmjVz5sxE7liBPg8tWrRo0aJFJBI5fPjwX//617Vr1+7bt+/YsWMNGjRo2LDhKaecctZZZx23Q3Ux18RevXpFIpF33nnn1Vdf3bZtW/SDN2TIkOjtZ555Zt++fZcsWZKqhyvSa5X4O17Mty/6f3zLly+fP3/+tm3bUrKhNYkp9erVq1u3btGfV6xYMXfu3O3bt+fm5rZs2fKiiy7q169fav8UABSfAAYqpMWLF3fs2LFKlSp9+/Z9+eWXj/vt+eefH4lEcnNz33rrrfy3X3bZZVWrVs3Nzf3DH/4QPUQz6siRIwcOHNiwYcNHH300ceLEmjVr9uvX79VXX01wMrfddttxt+zZs2fPnj1r167dunXrmDFjGjZsePrpp5+4C2ieWrVq3XTTTV27do1EIitWrHjkkUcK3KOy+A80derUN998M++fmzZt+v3vf//rX/+6TZs2tWvXbt++fYLbGIcMGRL94bXXXnv22Wfzbt+8efOf/vSnnTt3pnabWDGfeKqedampWJ+H2rVrR3+YNWvWG2+8cdxkNm/e/Prrrx93l+KviSd+8B566KEvv/xyxIgRkUjkkksuyR/AKVnxU/4pKv7bN3PmzFmzZhXpQVM+pcGDB0d/mDNnzl//+te827ds2fLII4/s3Llz9OjRKZwhQPHZBRqokFauXBnd4hFt3fxOOumk6GaZjz76aNeuXXm3V6tWrUePHpFIZO3atfm/BOe3ZMmSzMzMSCTSqVOnlMxz4cKF0R8yMjIKG3PSSSf9x3/8R7R25syZ86c//SmJ4wkTeaDNmzfn/wYflZubm3ffZs2aJfJY6enpp5xySiQS2b9/f/6vvHlmzZr15ZdfJrKo4ov7xFP1rEtNhfs8fPbZZ9GNnxkZGVWrVo07vvhrYmEfvBdffDF6LqvWrVs3atQoVQ8XKfVPUSJv3+7du2fPnp3CB42twCmlp6dH/7lv374XX3zxxHvNmTNn586dpTNDgATZAgxUSFlZWStXruzfv3/z5s07duy4YcOGvF/169cveiBc3qHCUW3atIkeL9elS5ennnoqcsLxcvn/WdQDGlu0aNG3b9+OHTs2a9YsPT29evXqxw1o2LBhgXds06bN0KFDGzVqdPTo0alTpx435xQ+UCQSOe5w6DxffPFF9IfCjpA8TuvWraOv1erVqwvcPzM3N/edd94ZOnRoIktLUNJPPFXPunRUxM/D4cOHZ8yY8f3vf/+cc87p1KnTBx98sGXLlu3bt2/ZsuXQoUMnji/+mljYB+/YsWOrVq2KbpNs27btvn37UvJwkRL7FBXn7VuzZk2BJ9YupiJNKe9PwZo1awo8bXhubu6qVauGDRuW8nkCJE0AAxXV4sWLoyfBOv/88/MCOC0tLbpN+NChQ8edILpBgwZ5Y+KeKqZWrVoJTiMtLW3s2LGXXHJJlSqx9qnJ2030OHknlZk9e3bs2inmA0UikYMHDxZ4e1ZWVvSHRDbfRSKR6PHVkUgk/wb246RwC3Axn3iqnnXpqIifh0gkEj0MddiwYV26dOnTp0/0sM/c3NxPPvlk6dKlb731Vv5jiYu/JibywatXr16qHi5SAp+i4r99SVywLeVTSuRPQYxfAZQJAQxUVBs3btyxY0eLFi3OPffcadOmRb+Jnnrqqd/61rcikcjy5cuPO39P7G91x0n8ZKpDhw5NZPtGYQt89913zzjjjBo1aowYMWL79u2FXdWp+A9UylI4jQr0xIs/h4r7ediwYcOGDRuqVavWrl271q1bZ2RkdO7cOSMjIyMjY/DgwXfffXdesJXQmnicvLPflc7DFVXx377kLtwdQ3GmFOPaywDljQAGKrC33nrrO9/5Tq1atc4555zoOW/yLox04tazAwcORH94/fXXn3nmmZRMoEqVKnlfGRcvXvz3v//9888//+qrr44cORL9elqrVq1HH300xhI++uijl19++bbbbktPT7/55psfe+yx/CfvSeEDpVDe1rCmTZsWNibGr4qkXD3xvD1Oj7v2TJ68rY5Jq4ifh/xycnI2bdq0adOm6CGjPXv2/MEPftCsWbMbbrjhN7/5TXRM8dfERD54eZ/Skljxi6kcvn3JTSnvRY7+t2OBUvWnACBVnAQLqMCWLl0a/XIW7d5oCUcikejxh8cN3r59e/S4wbPOOitVe702bdo02jzLli177LHH1q5du2vXrsOHD+dtnGnTpk3chWzcuPGuu+46cOBAlSpVJk6cePHFF5fQA6VK9DInkUike/fuBV6LNS0tLe8iScVUrp543hGtJ598coEDCrwaaiRfOSeiwn0eYvjHP/4RPWNwp06d8naXLf6aWNgHr0qVKnkfvK1bt6bq4ZIQ+x0vh29fclPK+1PQrVu3Al/btLS0s846qyQnDlBkAhiowDIzM997771IJHLqqaeefPLJvXv3jm6aW7Ro0YmDDx8+HP0u3rRp06uvvrqwfQtr1649fvz4GCdfzS/vDDEF7gFYu3bt733ve4ksZ+vWrXfeeeeePXvS0tKuuuqqyy+/vIQeKCUOHTq0cePGSCTSsGHDAq9xMnLkyBhbhIqkXD3xzz//PPrDgAEDTtyxtn///h07dizwjnnXaI1xTqP8Ktbn4ZxzzrnssssK3CqelpaWdwhunTp1oj8Uf00s7IM3atSoJk2aRCKR7du3R8+AlZKHS0Lsd7xcvX1RyU3p0KFDmzdvjkQijRo1GjVq1IkDhg8fXt7Osg5gF2igYlu0aFH0Gifnn3/+6aefHolEcnJyli1bVuDgF198sWvXrlWrVh04cGBGRsb8+fPXr1+/e/fuo0eP1qtXr23btt26devbt2+tWrViHHuZ3+7du3NycqpVq9anT5/MzMwlS5bs2rWrSpUqTZo0OfPMM4cMGZJ3LZa4du7ceeedd/785z9v1qzZqFGj0tPT81/mNIUPlBJz586Nxt7QoUObNm362muvRTe4tW7d+uKLL46eAyklytUT37Jly9dff12nTp3WrVvfdtttM2fO/Oc//3n06NHWrVsPGDAgb/f7Ap9Fbm5uWlpaz549V6xYsWnTpuMOUD9RBfo81KxZ88orrxw8ePBbb721du3a7du3Hzp0qE6dOm3atLnooouiSZmdnb137968uxR/TYx+8F599dVt27ZFIpHWrVsPHjy4d+/e0d++9tpr+QenfMWPK/Y7Xq7evmJOae7cuR06dIhEIsOHD2/atOncuXOj70jLli0vuuiivJO6AZQfAhgoAw0aNJg2bVqMAa+++uqMGTMSWdR77723f//+hg0bXnjhhdFNTKtWrSrslK3btm2bOnXqhAkT0tLS2rRpc9111yUx+fwOHz68cuXK8847Ly0tbejQoSde+GfRokUDBgxIcGl79uy58847/+3f/q1t27aXXHJJ7dq1n3jiiegGmdQ+UPH9/e9/f+edd6K7m/bs2bNnz575f5ubm7t8+fKUZHC5euI5OTnz5s0bOXJkJBI588wzj9vhOScnZ/ny5QV+48/Ozt64cWPHjh3r1q37i1/8Iv+vJk6cmLe18DgV6PMQiUTq1as3bNiwws6iNH/+/PxXMy7mmrhixYqe/+PE377//vtLly7Nf0vKV/y44r7j5e3tS3pKK1asOO+887p16xaJRHr16tWrV6/8v83/p6AkLtoEkAS7QAMV27Fjx6JfdvN2sIx98ZjFixf/4Q9/yMzMLGzA119/PX369Oh+fYmYNm3ap59+WuCvli1bVtST7hw4cOCuu+6K7mA8YMCAH/7wh3lH1qX2gYpvypQpq1evPvH2Y8eOTZ8+vbDrpiahXD3xl1566f333z/x9qysrIceemjTpk2F3fGFF15I4rS9FeLzsHLlylmzZuVdEOhEixcv/utf/3rijUmviZs3b37iiScKfD3XrVt3//33n7gfb8pX/Lhiv+Pl5+3Lk/SUHnzwwQJXiuifguinNxKJfPPNN6mYJkBx2QIMVHiLFy++9NJLoz/v2bMnbnqtXr36X//1X/v06dOtW7d27drVq1evatWqBw4c2LJly5o1a5YtWxZ399T8vv766zvuuGPQoEG9evVq2bJltWrVMjMzt2zZ8tZbb61evTrvyLrEHTp06He/+92tt9565plnnnvuubVq1br//vuzs7NT/kDFlJ2dfd99951zzjkDBgxo165d7dq1MzMz169fP2/evM2bN6dw18eyeuIFHgyZk5Nz7733nn/++X379m3VqlWNGjX27t37/vvvv/766zt37rzgggsKW9pHH310++23DxkypGPHjg0bNizsPNInKv+fh+zs7JkzZ77++uv9+vXr3r17mzZt0tPTs7Ozd+3atXHjxiVLlhRWlcVZE996662tW7cOHjy4U6dOjRo1Onz48NatW5csWbJs2bLCLsmT2hU/rtjvePl5+4o/paysrHvuuad37979+vVr27Zt7dq19+/fv379+rlz527ZsmXcuHHRYXmn4wYoW2mlf5wJAJRbGRkZ//mf/xmJRJ577rmXX365rKcDFViVKlV+//vfn3zyydnZ2RMnTrQXNFAe2AUaAP6/Fi1aRH+IsbsskIgrrrgies2wDz/8UP0C5YRdoAEgEolEatSo0a5duxEjRkT/GT2ZLRDbOeec06tXr1WrVm3btm3//v2HDh1KT09v3779RRdd1LVr1+iYN998s2wnCZBHAANAZNy4cfnPfLtz587ohZ2A2KpXr17YGbmj3n333QJPmAdQJgQwAPwvOTk5Tz75ZFnPAiqDd955Z8qUKWU9C4D/TwADQCQSieTm5h48eHDDhg1z5sxJ4eVwoHJbuXJlVlZW9ATgDRo0qFevXk5Ozv79+zdu3Lh06dIPP/ywrCcI8L84CzQAAABBcBZoAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgiCAAQAACIIABgAAIAgCGAAAgCAIYAAAAIIggAEAAAiCAAYAACAIAhgAAIAgCGAAAACCIIABAAAIggAGAAAgCAIYAACAIAhgAAAAgvB/AQUgmHev/y1TAAAAAElFTkSuQmCC', 'base64')); } catch (_) {}
const PORT = Number(process.env.PORT || 8787);
const STREAM_KEY = (process.env.YOUTUBE_STREAM_KEY || '').trim().split(/\s+/)[0];
const ACCESS_TOKEN = (process.env.ACCESS_TOKEN || '').trim().split(/\s+/)[0];

// Tujuan live dari .env: TARGET_1_NAME, TARGET_1_URL, TARGET_1_KEY, TARGET_2_..., dst.
// YOUTUBE_STREAM_KEY lama tetap jalan sebagai tujuan "YouTube".
function cleanVal(v) { return String(v || '').trim().replace(/^"|"$/g, '').split(/\s+/)[0]; }
const DESTINATIONS = [];
for (let i = 1; i <= 8; i++) {
  const name = String(process.env['TARGET_' + i + '_NAME'] || '').trim();
  const url = cleanVal(process.env['TARGET_' + i + '_URL']).replace(/\/+$/, '');
  const key = cleanVal(process.env['TARGET_' + i + '_KEY']);
  if (name && url && key && !key.startsWith('UBAH_INI')) DESTINATIONS.push({ id: 'target' + i, name, url, key });
}
if (STREAM_KEY && STREAM_KEY !== 'UBAH_INI_JADI_STREAMKEY' && !DESTINATIONS.some(d => d.key === STREAM_KEY)) {
  DESTINATIONS.unshift({ id: 'youtube', name: 'YouTube', url: 'rtmp://a.rtmp.youtube.com/live2', key: STREAM_KEY });
}
if (!DESTINATIONS.length) {
  console.error('Belum ada tujuan live. Isi TARGET_1_NAME/TARGET_1_URL/TARGET_1_KEY atau YOUTUBE_STREAM_KEY di .env.');
  process.exit(1);
}
function destTargets(id) {
  if (id === 'semua') return DESTINATIONS;
  const found = DESTINATIONS.find(d => d.id === id);
  return found ? [found] : [DESTINATIONS[0]];
}
function outputArgs(targets) {
  // satu tujuan: flv biasa; banyak tujuan: tee, satu encode dikirim ke semua
  if (targets.length === 1) return ['-f', 'flv', targets[0].url + '/' + targets[0].key];
  const tee = targets.map(t => '[f=flv:onfail=ignore]' + (t.url + '/' + t.key).replace(/([\\|\[\]])/g, '\\$1')).join('|');
  return ['-f', 'tee', tee];
}
if (!ACCESS_TOKEN || ACCESS_TOKEN.length < 16) {
  console.error('ACCESS_TOKEN belum diisi atau kurang dari 16 karakter.');
  process.exit(1);
}

const page = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kamera Live</title>
<style>
  *{box-sizing:border-box}
  body{font-family:system-ui,sans-serif;background:#000;color:#eee;margin:0;overflow:hidden}
  h2{display:none}
  video{position:fixed;inset:0;width:100vw;height:100dvh;object-fit:cover;background:#000}
  .toolbar{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:96vw;padding:7px 9px;border-radius:999px;background:rgba(10,10,10,.55);backdrop-filter:blur(10px)}
  button{width:36px;height:36px;padding:0;margin:0;border:0;border-radius:50%;background:rgba(255,255,255,.12);color:#fff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
  button svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  button:disabled{opacity:.35}
  #start{background:#e33} #stop{background:#555}
  select{height:36px;border-radius:18px;border:0;background:rgba(255,255,255,.12);color:#fff;padding:0 8px;font-size:12px}
  #status{position:fixed;left:12px;top:12px;max-width:min(520px,90vw);padding:7px 11px;border-radius:12px;background:rgba(0,0,0,.5);backdrop-filter:blur(8px);font-size:13px;line-height:1.45}
  #stats{position:fixed;right:12px;top:12px;padding:6px 10px;border-radius:999px;background:rgba(0,0,0,.5);font-size:12px}
  #warn{position:fixed;left:50%;top:56px;transform:translateX(-50%);font-size:13px;text-shadow:0 1px 4px #000}
</style>
</head>
<body>
<h2>Kamera Live</h2>
<video id="preview" autoplay muted playsinline></video>
<div class="toolbar">
  <button id="camera" title="Nyalakan kamera" aria-label="Nyalakan kamera"><svg viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></button>
  <button id="flip" disabled title="Balik kamera" aria-label="Balik kamera"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg></button>
  <button id="landscape" title="Landscape full" aria-label="Landscape full"><svg viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M16 3h3a2 2 0 0 1 2 2v3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/><path d="M8 21H5a2 2 0 0 1-2-2v-3"/></svg></button>
  <button id="mute" title="Mute / nyalakan suara" aria-label="Mute"><svg viewBox="0 0 24 24"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/></svg></button>
  <button id="zoomOut" title="Zoom keluar" aria-label="Zoom keluar"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.5" y2="16.5"/><line x1="8" y1="11" x2="14" y2="11"/></svg></button>
  <button id="zoomIn" title="Zoom masuk" aria-label="Zoom masuk"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.5" y2="16.5"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg></button>
  <button id="torch" title="Senter" aria-label="Senter"><svg viewBox="0 0 24 24"><path d="M9 2h6l1 7H8z"/><path d="M8 9h8v3l-2 2v8H10v-8L8 12z"/></svg></button>
  <button id="scene" title="Scene segera kembali" aria-label="Scene segera kembali"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><line x1="10" y1="9" x2="10" y2="15"/><line x1="14" y1="9" x2="14" y2="15"/></svg></button>
  <button id="dark" title="Layar gelap" aria-label="Layar gelap"><svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg></button>
  <select id="slot" title="Slot kamera" aria-label="Slot kamera">
    <option value="1">Kamera 1</option><option value="2">Kamera 2</option>
    <option value="3">Kamera 3</option><option value="4">Kamera 4</option>
    <option value="5">Kamera 5</option>
  </select>
  <select id="dest" title="Tujuan live" aria-label="Tujuan live">${DESTINATIONS.map(d => '<option value="' + d.id + '">' + d.name.replace(/</g, '') + '</option>').join('')}${DESTINATIONS.length > 1 ? '<option value="semua">Semua tujuan</option>' : ''}</select>
  <select id="mode" title="Mode kualitas" aria-label="Mode kualitas">
    <option value="smooth">Smooth</option>
    <option value="normal">720p</option>
    <option value="keramaian">Ramai</option>
    <option value="ringan">540p</option>
  </select>
  <button id="start" disabled title="Mulai live" aria-label="Mulai live"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6" fill="currentColor" stroke="none"/></svg></button>
  <button id="stop" disabled title="Stop" aria-label="Stop"><svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" fill="currentColor" stroke="none"/></svg></button>
</div>
<div style="position:fixed;left:50%;bottom:64px;transform:translateX(-50%);height:4px;width:min(320px,70vw);background:rgba(255,255,255,.2);border-radius:2px"><div id="meter" style="height:4px;width:0;background:#4caf50;border-radius:2px"></div></div>
<div id="stats" style="color:#9f9"></div>
<div id="warn" style="color:#ff5252;font-weight:bold"></div>
<div id="status">Tekan “Nyalakan kamera”, lalu izinkan kamera dan mikrofon.</div>
<div id="darkOverlay" style="display:none;position:fixed;inset:0;background:#000;z-index:99;color:#222;align-items:center;justify-content:center;font-size:14px">Ketuk untuk menyalakan layar</div>
<script>
const preview = document.getElementById('preview');
const statusEl = document.getElementById('status');
const cameraBtn = document.getElementById('camera');
const flipBtn = document.getElementById('flip');
const landscapeBtn = document.getElementById('landscape');
const darkBtn = document.getElementById('dark');
const darkOverlay = document.getElementById('darkOverlay');
const modeSel = document.getElementById('mode');
const destSel = document.getElementById('dest');
const slotSel = document.getElementById('slot');
const statsEl = document.getElementById('stats');
const meterEl = document.getElementById('meter');
const warnEl = document.getElementById('warn');
const muteBtn = document.getElementById('mute');
const zoomInBtn = document.getElementById('zoomIn');
const zoomOutBtn = document.getElementById('zoomOut');
const torchBtn = document.getElementById('torch');
const sceneBtn = document.getElementById('scene');
const startBtn = document.getElementById('start');
const stopBtn = document.getElementById('stop');
let stream = null;
let recorder = null;
let socket = null;
let facingMode = 'user';
let liveDesired = false;
let recorderGen = 0;
let suppressReconnect = false;
let muted = false;
let torchOn = false;
let zoomLevel = 1;
let sceneOn = false;
let batteryInfo = null;
if (navigator.getBattery) navigator.getBattery().then(b => { batteryInfo = b; }).catch(() => {});
let reconnects = 0;
let liveStartedAt = 0;
let bytesSent = 0;
let statsTimer = null;
const MODES = { smooth: 3000000, normal: 4500000, keramaian: 3000000, ringan: 1800000 };

function setStatus(text) { statusEl.textContent = text; }
function token() {
  let value = localStorage.getItem('liveToken');
  if (!value) {
    value = prompt('Masukkan token akses live:') || '';
    if (value) localStorage.setItem('liveToken', value);
  }
  return value;
}

let audioCtx = null;
function startMeter() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    (function tick() {
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128));
      meterEl.style.width = Math.min(100, Math.round(peak / 128 * 140)) + '%';
      meterEl.style.background = muted ? '#888' : (peak > 110 ? '#ff5252' : '#4caf50');
      requestAnimationFrame(tick);
    })();
  } catch (_) {}
}

async function startCamera() {
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, aspectRatio: { ideal: 16/9 }, frameRate: { ideal: 30 }, facingMode: { ideal: facingMode } },
    audio: { echoCancellation: true, noiseSuppression: true }
  });
  preview.srcObject = stream;
  startMeter();
  startBtn.disabled = false;
  flipBtn.disabled = false;
  const track = stream.getVideoTracks()[0];
  const s = track.getSettings();
  const portrait = (s.height || 0) > (s.width || 0);
  setStatus('Kamera ' + (facingMode === 'user' ? 'depan' : 'belakang') + ' siap: ' + (s.width || '?') + 'x' + (s.height || '?') + (portrait ? '. HP masih tegak, putar ke landscape / tekan Landscape full supaya full frame tanpa hitam.' : '. Landscape 16:9, full tangkapan. Tekan “Mulai live”.'));
}

cameraBtn.onclick = async () => {
  try { await startCamera(); }
  catch (err) { setStatus('Kamera gagal dibuka: ' + err.message); }
};

flipBtn.onclick = async () => {
  const wasLive = recorder && recorder.state === 'recording';
  facingMode = facingMode === 'user' ? 'environment' : 'user';
  try {
    if (wasLive) stopSending(false);
    await startCamera();
    if (wasLive) setTimeout(() => { suppressReconnect = false; startLive(); }, 700);
  } catch (err) {
    setStatus('Balik kamera gagal: ' + err.message);
  }
};

function stopSending(manual) {
  if (manual) liveDesired = false; else suppressReconnect = true;
  if (recorder && recorder.state !== 'inactive') recorder.stop();
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'stop' }));
  const old = socket;
  setTimeout(() => old && old.close(), 400);
}

function startLive() {
  const vs = stream ? stream.getVideoTracks()[0].getSettings() : {};
  if ((vs.height || 0) > (vs.width || 0)) {
    setStatus('HP masih tegak (' + vs.width + 'x' + vs.height + '). Putar ke landscape / tekan Landscape full dulu, lalu nyalakan kamera lagi supaya full tangkapan 16:9 tanpa hitam.');
    return;
  }
  keepAwake();
  const accessToken = token();
  if (!accessToken) { setStatus('Token kosong.'); return; }
  liveDesired = true;
  if (!liveStartedAt) liveStartedAt = Date.now();
  const mode = MODES[modeSel.value] ? modeSel.value : 'normal';

  const candidates = [
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm'
  ];
  const mimeType = candidates.find(type => window.MediaRecorder && MediaRecorder.isTypeSupported(type)) || '';
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(protocol + '//' + location.host + '/ingest?token=' + encodeURIComponent(accessToken));
  socket.binaryType = 'arraybuffer';
  const mySocket = socket;

  socket.onopen = () => {
    socket.send(JSON.stringify({ type: 'start', mimeType, mode, dest: destSel.value, slot: Number(slotSel.value) }));
    recorder = new MediaRecorder(stream, {
      mimeType: mimeType || undefined,
      videoBitsPerSecond: MODES[mode],
      audioBitsPerSecond: 128000
    });
    let headerSent = false;
    const gen = ++recorderGen;
    recorder.ondataavailable = async event => {
      if (gen !== recorderGen) return;
      if (event.data.size && socket.readyState === WebSocket.OPEN) {
        if (!headerSent) { socket.send(JSON.stringify({ type: 'header' })); headerSent = true; }
        bytesSent += event.data.size;
        socket.send(await event.data.arrayBuffer());
      }
    };
    recorder.start(mode === 'smooth' ? 100 : 250);
    startBtn.disabled = true;
    stopBtn.disabled = false;
    setStatus('Masuk slot kamera ' + slotSel.value + ' mode ' + mode + '. Atur live dari halaman /kontrol di laptop/HP kontrol.');
    clearInterval(statsTimer);
    let lastBytes = bytesSent, lastAt = Date.now();
    statsTimer = setInterval(() => {
      const now = Date.now();
      const kbps = Math.round((bytesSent - lastBytes) * 8 / Math.max(1, now - lastAt));
      lastBytes = bytesSent; lastAt = now;
      const sec = Math.floor((now - liveStartedAt) / 1000);
      const mm = String(Math.floor(sec / 60)).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      statsEl.textContent = 'Durasi ' + mm + ':' + ss + ' · terkirim ' + kbps + ' Kbps · sambung ulang ' + reconnects + 'x';
      const warns = [];
      if (batteryInfo && !batteryInfo.charging && batteryInfo.level < 0.2) warns.push('Baterai ' + Math.round(batteryInfo.level * 100) + '% — colok charger!');
      if (kbps > 0 && kbps < MODES[modeSel.value] / 2000) warns.push('Jaringan lemah — bitrate jatuh, pindah posisi / turunkan mode.');
      warnEl.textContent = warns.join(' ');
    }, 1000);
  };
  socket.onmessage = event => {
    try {
      const msg = JSON.parse(String(event.data));
      if (msg.type === 'restart') {
        // Server menyusun ulang program: mulai recorder baru agar header stream terkirim lagi.
        if (recorder && recorder.state !== 'inactive') recorder.stop();
        setTimeout(() => {
          if (!liveDesired || socket.readyState !== WebSocket.OPEN) return;
          recorder = new MediaRecorder(stream, {
            mimeType: mimeType || undefined,
            videoBitsPerSecond: MODES[mode],
            audioBitsPerSecond: 128000
          });
          let headerSent2 = false;
          const gen2 = ++recorderGen;
          recorder.ondataavailable = async e => {
            if (gen2 !== recorderGen) return;
            if (e.data.size && socket.readyState === WebSocket.OPEN) {
              if (!headerSent2) { socket.send(JSON.stringify({ type: 'header' })); headerSent2 = true; }
              bytesSent += e.data.size;
              socket.send(await e.data.arrayBuffer());
            }
          };
          recorder.start(mode === 'smooth' ? 100 : 250);
        }, 250);
        return;
      }
    } catch (_) {}
    setStatus(String(event.data));
  };
  clearInterval(window.__snapTimer);
  window.__snapTimer = setInterval(() => {
    if (!stream || socket.readyState !== WebSocket.OPEN) return;
    try {
      const c = document.createElement('canvas');
      c.width = 320; c.height = 180;
      c.getContext('2d').drawImage(preview, 0, 0, 320, 180);
      socket.send(JSON.stringify({ type: 'snapshot', img: c.toDataURL('image/jpeg', 0.6) }));
    } catch (_) {}
  }, 1000);
  socket.onerror = () => setStatus('Koneksi ke server gagal. Cek token dan tunnel.');
  socket.onclose = () => {
    if (socket !== mySocket) return;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (liveDesired && !suppressReconnect) {
      reconnects++;
      setStatus('Koneksi putus, menyambung ulang otomatis...');
      setTimeout(() => { if (liveDesired) startLive(); }, 2000);
    } else if (!liveDesired) {
      clearInterval(statsTimer);
      statsEl.textContent = '';
      liveStartedAt = 0; bytesSent = 0;
      startBtn.disabled = !stream;
      stopBtn.disabled = true;
    }
  };
}

startBtn.onclick = () => { reconnects = 0; startLive(); };

stopBtn.onclick = () => {
  stopSending(true);
  startBtn.disabled = false;
  stopBtn.disabled = true;
  setStatus('Live dihentikan dari HP. Klik End stream juga di YouTube Studio.');
};
let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (_) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && recorder && recorder.state === 'recording') keepAwake();
});

landscapeBtn.onclick = async () => {
  try {
    await document.documentElement.requestFullscreen();
    if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
    setStatus('Mode landscape. Nyalakan kamera / mulai live dari posisi ini.');
  } catch (err) {
    setStatus('Kunci landscape gagal di browser ini: ' + err.message + '. Putar HP manual ke landscape.');
  }
};

darkBtn.onclick = async () => {
  await keepAwake();
  darkOverlay.style.display = 'flex';
};
darkOverlay.onclick = () => { darkOverlay.style.display = 'none'; };

muteBtn.onclick = () => {
  if (!stream) return;
  muted = !muted;
  stream.getAudioTracks().forEach(t => { t.enabled = !muted; });
  muteBtn.style.background = muted ? '#e33' : '#333';
  setStatus(muted ? 'Suara dimatikan (mute).' : 'Suara dinyalakan.');
};

async function applyZoom(delta) {
  if (!stream) return;
  const track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  if (!caps.zoom) { setStatus('Zoom tidak didukung browser/HP ini.'); return; }
  zoomLevel = Math.min(caps.zoom.max, Math.max(caps.zoom.min, zoomLevel + delta));
  try {
    await track.applyConstraints({ advanced: [{ zoom: zoomLevel }] });
    setStatus('Zoom ' + zoomLevel.toFixed(1) + 'x');
  } catch (err) { setStatus('Zoom gagal: ' + err.message); }
}
zoomInBtn.onclick = () => applyZoom(0.5);
zoomOutBtn.onclick = () => applyZoom(-0.5);

torchBtn.onclick = async () => {
  if (!stream) return;
  const track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  if (!caps.torch) { setStatus('Senter tidak didukung browser/HP ini (biasanya hanya kamera belakang).'); return; }
  torchOn = !torchOn;
  try {
    await track.applyConstraints({ advanced: [{ torch: torchOn }] });
    torchBtn.style.background = torchOn ? '#f9a825' : '#333';
    setStatus(torchOn ? 'Senter menyala.' : 'Senter mati.');
  } catch (err) { setStatus('Senter gagal: ' + err.message); }
};

preview.onclick = async event => {
  if (!stream) return;
  const track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  if (!caps.focusMode || !caps.focusMode.includes('manual')) return;
  const rect = preview.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width;
  const y = (event.clientY - rect.top) / rect.height;
  try {
    await track.applyConstraints({ advanced: [{ focusMode: 'manual', pointsOfInterest: [{ x, y }] }] });
    setStatus('Fokus dikunci di titik yang diketuk.');
  } catch (_) {}
};

sceneBtn.onclick = () => {
  if (!sceneOn) {
    if (!socket || socket.readyState !== WebSocket.OPEN) { setStatus('Scene hanya bisa saat live berjalan.'); return; }
    sceneOn = true;
    sceneBtn.style.background = '#f9a825';
    socket.send(JSON.stringify({ type: 'scene' }));
    stopSending(false);
    suppressReconnect = true;
    setStatus('Scene “Segera kembali” tayang. Tekan tombol scene lagi untuk kembali ke kamera.');
  } else {
    sceneOn = false;
    sceneBtn.style.background = '#333';
    suppressReconnect = false;
    startLive();
  }
};

let orientTimer = null;
window.addEventListener('resize', () => {
  if (!stream) return;
  clearTimeout(orientTimer);
  orientTimer = setTimeout(async () => {
    const s = stream.getVideoTracks()[0].getSettings();
    const landscapeScreen = window.innerWidth > window.innerHeight;
    const landscapeVideo = (s.width || 0) > (s.height || 0);
    if (landscapeScreen === landscapeVideo) return;
    const wasLive = recorder && recorder.state === 'recording';
    try {
      if (wasLive) stopSending(false);
      await startCamera();
      if (wasLive) setTimeout(() => { suppressReconnect = false; startLive(); }, 700);
    } catch (_) {}
  }, 600);
});
</script>
</body>
</html>`;

// ===== Switcher 5 slot kamera =====
// HP kamera masuk ke slot 1-5 lewat /kamera. Halaman /kontrol (laptop/HP
// kontrol terpisah) mengatur layout, kamera utama, mic, tujuan, dan mode.
// Server menggabungkan kamera terpilih dengan ffmpeg lalu mengirim ke tujuan.
const cams = new Map(); // slot -> { ws, mime, snapshot, writer, lastSeen }
const program = {
  running: false, layout: 'full', main: 1, mic: 1,
  dest: DESTINATIONS[0].id, mode: 'keramaian', ffmpeg: null, startedAt: 0,
  effect: 'normal', ornaments: [], adFile: null, adAuto: true,
  adAutoActive: false, adHasAudio: false, beforeAd: null
};
const EFFECTS = {
  normal: '', cerah: 'eq=brightness=0.08:saturation=1.25',
  kontras: 'eq=contrast=1.25:saturation=1.1', bw: 'eq=saturation=0',
  sepia: 'colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131',
  dingin: 'colorbalance=rs=-0.12:gs=0:bs=0.22',
  hangat: 'colorbalance=rs=0.2:gs=0.04:bs=-0.18'
};
const FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/noto/NotoSans-Bold.ttf',
  '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/liberation/LiberationSans-Bold.ttf'
];
const FONT_FILE = FONT_CANDIDATES.find(f => { try { return fs.existsSync(f); } catch (_) { return false; } }) || '';
function saveState() {
  try {
    fs.writeFileSync(path.join(UPLOAD_DIR, 'state.json'), JSON.stringify({
      effect: program.effect, ornaments: program.ornaments,
      adFile: program.adFile, adAuto: program.adAuto
    }));
  } catch (_) {}
}
function probeHasAudio(file) {
  try {
    const out = require('child_process').execFileSync('ffprobe',
      ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file],
      { encoding: 'utf8', timeout: 10000 });
    return out.trim().length > 0;
  } catch (_) { return false; }
}
try {
  const saved = JSON.parse(fs.readFileSync(path.join(UPLOAD_DIR, 'state.json'), 'utf8'));
  if (EFFECTS[saved.effect] !== undefined) program.effect = saved.effect;
  if (Array.isArray(saved.ornaments)) program.ornaments = saved.ornaments.slice(0, 20);
  if (typeof saved.adAuto === 'boolean') program.adAuto = saved.adAuto;
  if (saved.adFile && /^[a-zA-Z0-9._-]+$/.test(saved.adFile) &&
      fs.existsSync(path.join(UPLOAD_DIR, saved.adFile))) {
    program.adFile = saved.adFile;
    program.adHasAudio = probeHasAudio(path.join(UPLOAD_DIR, saved.adFile));
  }
} catch (_) {}
const PRESETS = {
  smooth: { w: 1280, h: 720, preset: 'ultrafast', bitrate: '3000k', smooth: true },
  normal: { w: 1280, h: 720, preset: 'superfast', bitrate: '4500k' },
  keramaian: { w: 1280, h: 720, preset: 'ultrafast', bitrate: '3000k' },
  ringan: { w: 960, h: 540, preset: 'ultrafast', bitrate: '1800k' }
};
function onlineSlots() { return [...cams.keys()].sort((a, b) => a - b); }
function fifoPath(slot) { return '/tmp/livecloud-cam' + slot + '.fifo'; }
function ensureFifo(slot) {
  try { fs.unlinkSync(fifoPath(slot)); } catch (_) {}
  require('child_process').execFileSync('mkfifo', [fifoPath(slot)]);
}
function stopProgram() {
  if (program.ffmpeg && !program.ffmpeg.killed) {
    try { program.ffmpeg.kill('SIGTERM'); } catch (_) {}
  }
  program.ffmpeg = null;
  program.running = false;
  for (const cam of cams.values()) {
    if (cam.writer) { try { cam.writer.destroy(); } catch (_) {} cam.writer = null; }
  }
}
function layoutSlots() {
  const online = onlineSlots();
  const main = online.includes(program.main) ? program.main : online[0];
  const others = online.filter(s => s !== main);
  if (program.layout === 'scene' || program.layout === 'ad') return { main, slots: [] };
  if (program.layout === 'full') return { main, slots: main ? [main] : [] };
  if (program.layout === 'pip' || program.layout === 'side') {
    return { main, slots: [main, others[0]].filter(Boolean) };
  }
  // grid: kamera utama dulu, lalu sisanya, maksimal 5
  return { main, slots: [main, ...others].filter(Boolean).slice(0, 5) };
}
function buildFilter(slots, main, cfg, overlayIndex, ornamentInputs) {
  const W = cfg.w, H = cfg.h;
  const parts = [];
  const cell = (i, w, h, label) => {
    parts.push('[' + i + ':v]scale=' + w + ':' + h + ':force_original_aspect_ratio=decrease,pad=' + w + ':' + h + ':(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1[' + label + ']');
  };
  let base;
  if (program.layout === 'scene' || program.layout === 'ad' || !slots.length) {
    parts.push('[0:v]scale=' + W + ':' + H + ':force_original_aspect_ratio=decrease,pad=' + W + ':' + H + ':(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1[base]');
    base = 'base';
  } else if (program.layout === 'full' || slots.length === 1) {
    cell(0, W, H, 'base'); base = 'base';
  } else if (program.layout === 'pip') {
    cell(0, W, H, 'mainv');
    cell(1, Math.round(W * 0.28), Math.round(H * 0.28), 'pipv');
    parts.push('[mainv][pipv]overlay=W-w-16:H-h-16[base]');
    base = 'base';
  } else if (program.layout === 'side') {
    const cw = Math.floor(W / 2);
    parts.push('[0:v]scale=' + cw + ':' + H + ':force_original_aspect_ratio=increase,crop=' + cw + ':' + H + ',fps=30,setsar=1[left]');
    parts.push('[1:v]scale=' + (W - cw) + ':' + H + ':force_original_aspect_ratio=increase,crop=' + (W - cw) + ':' + H + ',fps=30,setsar=1[right]');
    parts.push('[left][right]hstack=inputs=2[base]');
    base = 'base';
  } else {
    // grid di atas kanvas hitam
    parts.push('color=c=black:s=' + W + 'x' + H + ':r=30[canvas]');
    const cols = slots.length <= 2 ? 2 : (slots.length <= 4 ? 2 : 3);
    const rows = Math.ceil(slots.length / cols);
    const cw = Math.floor(W / cols), ch = Math.floor(H / rows);
    slots.forEach((slot, i) => cell(i, cw, ch, 'cell' + i));
    let cur = 'canvas';
    slots.forEach((slot, i) => {
      const x = (i % cols) * cw + (slots.length === 5 && i === 4 ? Math.floor(cw / 2) : 0);
      const y = Math.floor(i / cols) * ch;
      const out = i === slots.length - 1 ? 'base' : 'g' + i;
      parts.push('[' + cur + '][cell' + i + ']overlay=' + x + ':' + y + '[' + out + ']');
      cur = out;
    });
    base = 'base';
  }
  // efek program
  const fx = EFFECTS[program.effect];
  if (fx) { parts.push('[' + base + ']' + fx + '[fx]'); base = 'fx'; }
  // logo bawaan
  if (overlayIndex !== null) {
    parts.push('[' + overlayIndex + ':v]scale=' + Math.round(W * 0.28) + ':-1[logo]');
    parts.push('[' + base + '][logo]overlay=W-w-16:16[withlogo]');
    base = 'withlogo';
  }
  // ornamen pengguna (teks & gambar), posisi relatif frame
  (ornamentInputs || []).forEach((item, i) => {
    const orn = item.orn;
    const x = Math.round((orn.x || 0) * W), y = Math.round((orn.y || 0) * H);
    const out = 'orn' + i;
    if (orn.type === 'image') {
      const w = Math.max(16, Math.round((orn.w || 0.2) * W));
      parts.push('[' + item.index + ':v]scale=' + w + ':-1,format=rgba,colorchannelmixer=aa=' +
        (orn.opacity == null ? 1 : orn.opacity) + '[ornimg' + i + ']');
      parts.push('[' + base + '][ornimg' + i + ']overlay=' + x + ':' + y + '[' + out + ']');
    } else {
      const fontSize = Math.max(12, Math.round((orn.fontSize || 40) * H / 720));
      const alpha = orn.opacity == null ? 1 : orn.opacity;
      const textFile = path.join(UPLOAD_DIR, 'text-' + orn.id + '.txt');
      try { fs.writeFileSync(textFile, String(orn.text || '')); } catch (_) {}
      const dt = 'drawtext=' + (FONT_FILE ? 'fontfile=' + FONT_FILE + ':' : '') +
        'textfile=' + textFile + ':expansion=none:fontsize=' + fontSize +
        ':fontcolor=white@' + alpha + ':box=1:boxcolor=black@' + (0.45 * alpha) +
        ':boxborderw=' + Math.round(fontSize * 0.28) + ':x=' + x + ':y=' + y;
      parts.push('[' + base + ']' + dt + '[' + out + ']');
    }
    base = out;
  });
  parts.push('[' + base + ']format=yuv420p[vout]');
  return parts.join(';');
}
function startProgram() {
  stopProgram();
  const cfg = PRESETS[program.mode] || PRESETS.keramaian;
  const { main, slots } = layoutSlots();
  if (program.layout === 'ad' && !program.adFile) {
    return { ok: false, error: 'Belum ada video iklan. Upload dulu dari halaman kontrol.' };
  }
  if (program.layout !== 'scene' && program.layout !== 'ad' && !slots.length) {
    return { ok: false, error: 'Belum ada kamera online di slot mana pun.' };
  }
  program.main = main || program.main;
  const targets = destTargets(program.dest);
  lastTargets = targets;
  activeDest = targets.map(t => t.name).join(' + ');
  activeMode = program.mode;
  // input: kamera terpilih (+ mic bila belum termasuk), overlay, audio senyap bila perlu
  const inputSlots = [...slots];
  const micSlot = program.mic && cams.has(program.mic) ? program.mic : null;
  if (micSlot && !inputSlots.includes(micSlot)) inputSlots.push(micSlot);
  const args = ['-hide_banner', '-loglevel', 'warning', '-fflags', '+genpts'];
  let inputCount = 0;
  if (program.layout === 'ad') {
    args.push('-stream_loop', '-1', '-i', path.join(UPLOAD_DIR, program.adFile));
    inputCount = 1;
  } else if (program.layout === 'scene' || !slots.length) {
    args.push('-loop', '1', '-framerate', '30', '-i', SCENE_PNG);
    inputCount = 1;
  } else {
    for (const slot of inputSlots) {
      ensureFifo(slot);
      args.push('-analyzeduration', cfg.smooth ? '2000000' : '5000000',
        '-probesize', cfg.smooth ? '2000000' : '5000000', '-i', fifoPath(slot));
    }
    inputCount = inputSlots.length;
  }
  let overlayIndex = null;
  if (!cfg.smooth && program.layout !== 'scene' && program.layout !== 'ad' && slots.length) {
    overlayIndex = inputCount++;
    args.push('-loop', '1', '-i', OVERLAY_PNG);
  }
  // input gambar ornamen yang tampil
  const ornamentInputs = [];
  for (const orn of program.ornaments) {
    if (!orn.visible) continue;
    if (orn.type === 'image') {
      const file = path.join(UPLOAD_DIR, orn.file || '');
      if (!orn.file || !fs.existsSync(file)) continue;
      ornamentInputs.push({ orn, index: inputCount++ });
      args.push('-loop', '1', '-i', file);
    } else if (orn.type === 'text' && orn.text) {
      ornamentInputs.push({ orn, index: null });
    }
  }
  const useMic = micSlot && program.layout !== 'scene' && program.layout !== 'ad' && slots.length;
  const useAdAudio = program.layout === 'ad' && program.adHasAudio;
  let silentIndex = null;
  if (!useMic && !useAdAudio) {
    silentIndex = inputCount++;
    args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  }
  args.push('-filter_complex', buildFilter(slots, main, cfg, overlayIndex, ornamentInputs), '-map', '[vout]');
  if (useMic) args.push('-map', inputSlots.indexOf(micSlot) + ':a?');
  else if (useAdAudio) args.push('-map', '0:a');
  else args.push('-map', silentIndex + ':a');
  args.push('-c:v', 'libx264', '-preset', cfg.preset,
    ...(cfg.smooth ? ['-tune', 'zerolatency'] : []),
    '-profile:v', 'high', '-b:v', cfg.bitrate, '-maxrate', cfg.bitrate,
    '-bufsize', cfg.smooth ? cfg.bitrate : '6000k',
    '-g', '60', '-keyint_min', '60', '-sc_threshold', '0',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2', '-y',
    ...outputArgs(targets));
  // Jalankan ffmpeg dan buka pipa dulu, baru minta HP kamera memulai ulang
  // recorder agar header stream barunya tidak terbuang.
  const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
  program.ffmpeg = ff;
  program.running = true;
  program.startedAt = Date.now();
  ff.stderr.on('data', chunk => process.stderr.write('[program] ' + chunk));
  ff.on('close', code => {
    console.log('program ffmpeg berhenti, kode', code);
    if (program.ffmpeg === ff) { program.ffmpeg = null; program.running = false; }
  });
  for (const slot of (slots.length ? inputSlots : [])) {
    const cam = cams.get(slot);
    if (!cam) continue;
    cam.accepting = false;
    cam.writer = fs.createWriteStream(fifoPath(slot));
    cam.writer.on('error', () => {});
  }
  setTimeout(() => {
    for (const slot of (slots.length ? inputSlots : [])) {
      const cam = cams.get(slot);
      if (cam && cam.ws.readyState === cam.ws.OPEN) cam.ws.send(JSON.stringify({ type: 'restart' }));
    }
  }, 200);
  console.log('Program live:', program.layout, 'kamera', slots.join(','), 'mic', micSlot || '-', 'ke', activeDest);
  program.running = true;
  return { ok: true };
}
function programState() {
  return {
    ok: true,
    program: {
      running: program.running, layout: program.layout, main: program.main,
      mic: program.mic, dest: program.dest, mode: program.mode,
      startedAt: program.startedAt, effect: program.effect,
      ornaments: program.ornaments,
      ad: { file: program.adFile, auto: program.adAuto, autoActive: program.adAutoActive }
    },
    effects: Object.keys(EFFECTS),
    cams: [1, 2, 3, 4, 5].map(slot => {
      const cam = cams.get(slot);
      return { slot, online: !!cam, snapshot: cam ? cam.snapshot : null };
    }),
    destinations: DESTINATIONS.map(d => ({ id: d.id, name: d.name }))
  };
}


// Keluaran per kamera untuk OBS: tiap slot dibuatkan HLS di /cam/N.m3u8.
// HP tetap mengirim sekali ke server; OBS mengambil dari server, bukan dari HP.
const HLS_DIR = '/tmp/livecloud-hls';
function hlsDir(slot) { return HLS_DIR + '/cam' + slot; }
function startCamHls(slot) {
  const cam = cams.get(slot);
  if (!cam) return;
  stopCamHls(cam);
  fs.mkdirSync(hlsDir(slot), { recursive: true });
  for (const f of fs.readdirSync(hlsDir(slot))) {
    try { fs.unlinkSync(hlsDir(slot) + '/' + f); } catch (_) {}
  }
  const args = ['-hide_banner', '-loglevel', 'warning', '-fflags', '+genpts',
    '-analyzeduration', '3000000', '-probesize', '3000000', '-i', 'pipe:0',
    '-map', '0:v:0', '-map', '0:a?',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-profile:v', 'high',
    '-b:v', '2500k', '-maxrate', '2500k', '-bufsize', '2500k',
    '-g', '30', '-keyint_min', '30', '-sc_threshold', '0', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
    '-f', 'hls', '-hls_time', '1', '-hls_list_size', '4',
    '-hls_flags', 'delete_segments+omit_endlist',
    '-hls_segment_filename', hlsDir(slot) + '/seg%05d.ts',
    hlsDir(slot) + '/index.m3u8'];
  cam.hls = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  cam.hls.stdin.on('error', () => {});
  cam.hls.stderr.on('data', chunk => process.stderr.write('[cam' + slot + ' hls] ' + chunk));
  cam.hls.on('close', () => { if (cam.hls) cam.hls = null; });
}
function stopCamHls(cam) {
  if (cam && cam.hls && !cam.hls.killed) {
    try { cam.hls.stdin.end(); } catch (_) {}
    const ff = cam.hls;
    setTimeout(() => { if (!ff.killed) ff.kill('SIGTERM'); }, 1000).unref();
  }
  if (cam) cam.hls = null;
}
function enterAd(auto) {
  if (!program.adFile) return { ok: false, error: 'Belum ada video iklan.' };
  if (program.layout !== 'ad') {
    program.beforeAd = { layout: program.layout, main: program.main, mic: program.mic };
  }
  program.layout = 'ad';
  program.adAutoActive = !!auto;
  return program.running ? startProgram() : { ok: true };
}
function exitAd() {
  const before = program.beforeAd || { layout: 'full', main: program.main, mic: program.mic };
  const online = onlineSlots();
  program.adAutoActive = false;
  if (online.length) {
    program.layout = before.layout === 'ad' ? 'full' : before.layout;
    program.main = online.includes(before.main) ? before.main : online[0];
    program.mic = online.includes(before.mic) ? before.mic : online[0];
  } else {
    program.layout = 'scene';
  }
  return program.running ? startProgram() : { ok: true };
}
function fallbackAfterCamLoss(lostSlot) {
  if (!program.running || program.layout === 'scene' || program.layout === 'ad') return;
  const wasUsed = program.main === lostSlot || program.mic === lostSlot ||
    ['pip', 'side', 'grid'].includes(program.layout);
  if (!wasUsed) return;
  const online = onlineSlots();
  if (online.length) {
    program.main = online[0];
    if (program.mic === lostSlot) program.mic = online[0];
    if (program.layout !== 'full') program.layout = 'full';
    console.log('Kamera', lostSlot, 'putus, program pindah ke kamera', program.main);
  } else if (program.adAuto && program.adFile) {
    console.log('Semua kamera putus, program pindah ke video iklan');
    enterAd(true);
    return;
  } else {
    program.layout = 'scene';
    console.log('Semua kamera putus, program pindah ke scene Segera kembali');
  }
  startProgram();
}

const controlPage = `<!doctype html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kontrol Switcher</title>
<style>
 *{box-sizing:border-box} body{font-family:system-ui,sans-serif;background:#0b0e13;color:#eee;margin:0;padding:10px}
 .stage{display:grid;grid-template-columns:1fr 1fr;gap:10px}
 .monitor{background:#000;border-radius:10px;overflow:hidden;border:3px solid #333}
 .monitor.program{border-color:#e33}.monitor.preview{border-color:#2e7d32}
 .monitor img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:#222}
 .monitor div{padding:6px 10px;font-size:13px}
 .cams{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-top:10px}
 .cam{background:#222;border:2px solid #444;border-radius:10px;overflow:hidden;cursor:pointer;text-align:center}
 .cam img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:#333}
 .cam.onair{border-color:#e33}.cam.picked{border-color:#2e7d32}.cam.off{opacity:.4}
 .cam div{padding:4px;font-size:12px}
 .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center}
 button,select{height:32px;border:0;border-radius:16px;background:rgba(255,255,255,.1);color:#fff;padding:0 12px;cursor:pointer;font-size:13px}
 button.active{background:#1565c0} #cut{background:#2e7d32;font-weight:bold}
 #go{background:#e33;font-weight:bold} #stop{background:#555}
 .screen{position:relative}
 #ornLayer{position:absolute;inset:0;overflow:hidden;touch-action:none}
 .orn{position:absolute;cursor:grab;user-select:none;-webkit-user-select:none;touch-action:none;line-height:1.15}
 .orn img{display:block;width:100%;pointer-events:none}
 .orn.txt{background:rgba(0,0,0,.45);color:#fff;font-weight:700;padding:.28em .45em;border-radius:.3em;white-space:nowrap}
 .orn.sel{outline:2px dashed #4fc3f7;outline-offset:2px}
 .hint{font-size:12px;opacity:.75}
 input[type=range]{width:110px;accent-color:#1565c0}
 input[type=text]{height:32px;border:0;border-radius:16px;background:rgba(255,255,255,.1);color:#fff;padding:0 12px;font-size:13px}
 .chk{display:inline-flex;gap:6px;align-items:center;font-size:13px}
 @media (max-width:700px){
   .stage{grid-template-columns:1fr}
   .stage .preview{display:none}
   .cams{grid-template-columns:repeat(2,1fr)}
   .bar{position:sticky;bottom:0;background:#111;padding:8px 0}
 }
</style></head><body>
<h2 style="margin:4px 0">Kontrol Switcher</h2>
<div class="stage">
 <div class="monitor program"><div class="screen"><video id="programVideo" autoplay muted playsinline style="width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:#222"></video><img id="programImg" style="display:none"><div id="ornLayer"></div></div><div>PROGRAM · <span id="programLabel">-</span></div></div>
 <div class="monitor preview"><img id="previewImg"><div>PREVIEW · <span id="previewLabel">-</span></div></div>
</div>
<div class="cams" id="cams"></div>
<div class="row bar">
 <button data-layout="full">Full</button>
 <button data-layout="pip">PiP</button>
 <button data-layout="side">Berdampingan</button>
 <button data-layout="grid">Grid</button>
 <button data-layout="scene">Segera kembali</button>
 <button id="cut">CUT</button>
</div>
<div class="row">
 <label>Mic <select id="mic"><option value="0">Mati</option></select></label>
 <label>Tujuan <select id="dest"></select></label>
 <label>Mode <select id="mode">
  <option value="smooth">Smooth</option><option value="keramaian">Ramai</option>
  <option value="normal">720p</option><option value="ringan">540p</option>
 </select></label>
 <button id="go">Mulai live</button>
 <button id="stop">Stop</button>
 <span id="status"></span>
</div>
<div class="row">
 <label>Efek <select id="effect">
  <option value="normal">Normal</option><option value="cerah">Cerah</option>
  <option value="kontras">Kontras</option><option value="bw">Hitam Putih</option>
  <option value="sepia">Sepia</option><option value="dingin">Dingin</option>
  <option value="hangat">Hangat</option>
 </select></label>
 <button id="addText">+ Teks</button>
 <button id="addImage">+ Gambar</button>
 <input type="file" id="imageFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
 <span class="hint">Geser ornamen di layar Program; diterapkan ke live saat dilepas (gambar membeku 1-3 detik).</span>
</div>
<div class="row" id="ornPanel" style="display:none">
 <input type="text" id="ornText" maxlength="120" placeholder="Teks ornamen">
 <label>Ukuran <input type="range" id="ornSize" min="5" max="100" value="22"></label>
 <label>Opacity <input type="range" id="ornOpacity" min="10" max="100" value="100"></label>
 <button id="ornVisible">Sembunyikan</button>
 <button id="ornDelete">Hapus</button>
</div>
<div class="row">
 <button id="uploadAd">Upload iklan</button>
 <input type="file" id="adFile" accept="video/mp4,video/webm,video/quicktime,.mov" hidden>
 <button id="playAd">Putar iklan</button>
 <button id="backCam">Kembali kamera</button>
 <label class="chk"><input type="checkbox" id="adAuto"> Iklan otomatis saat semua kamera putus</label>
 <span class="hint" id="adInfo"></span>
</div>
<script>
let token = sessionStorage.getItem('liveToken') || '';
if (!token) { token = prompt('Token akses:') || ''; sessionStorage.setItem('liveToken', token); }
let picked = 1, state = null;
const $ = id => document.getElementById(id);
async function api(path, body) {
  const res = await fetch(path, { method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Token': token },
    body: body ? JSON.stringify(body) : undefined });
  return res.json();
}
async function send(action) {
  const r = await api('/api/program', { action, layout: state.program.layout,
    main: picked, mic: Number($('mic').value), dest: $('dest').value, mode: $('mode').value });
  $('status').textContent = r.ok ? 'OK' : ('Gagal: ' + (r.error || ''));
  refresh();
}
document.querySelectorAll('[data-layout]').forEach(b => b.onclick = async () => {
  state.program.layout = b.dataset.layout;
  if (state.program.running) send('layout'); else refresh();
});
$('cut').onclick = () => send(state.program.running ? 'layout' : 'start');
$('go').onclick = () => send('start');
$('stop').onclick = () => send('stop');
async function refresh() {
  state = await api('/api/state');
  if (!state.ok) { $('status').textContent = 'Token salah.'; return; }
  const p = state.program;
  if (!state.cams.some(c => c.slot === picked && c.online)) {
    const first = state.cams.find(c => c.online); if (first) picked = first.slot;
  }
  const snap = slot => { const c = state.cams.find(c => c.slot === slot); return c && c.snapshot ? c.snapshot : ''; };
  $('programImg').src = snap(p.main);
  const pv = $('programVideo');
  if (p.layout === 'ad' && p.ad && p.ad.file) {
    const src = '/uploads/' + p.ad.file + '?token=' + encodeURIComponent(token);
    if (pv.dataset.src !== src) { pv.dataset.src = src; pv.src = src; pv.loop = true; pv.play().catch(()=>{}); }
    pv.style.display = 'block'; $('programImg').style.display = 'none';
  } else if (p.running && pv.canPlayType('application/vnd.apple.mpegurl')) {
    const src = '/cam/' + p.main + '.m3u8?token=' + encodeURIComponent(token);
    if (pv.dataset.src !== src) { pv.dataset.src = src; pv.src = src; pv.play().catch(()=>{}); }
    pv.style.display = 'block'; $('programImg').style.display = 'none';
  } else {
    if (pv.dataset.src && pv.dataset.src.startsWith('/uploads/')) { pv.pause(); pv.removeAttribute('src'); pv.dataset.src = ''; pv.load(); }
    pv.style.display = 'none'; $('programImg').style.display = 'block';
  }
  $('previewImg').src = snap(picked);
  $('programLabel').textContent = (p.running ? 'LIVE · ' : '') +
    (p.layout === 'ad' ? 'IKLAN' : p.layout + ' · kamera ' + p.main);
  if (!ornDirty && !dragging && JSON.stringify(p.ornaments) !== JSON.stringify(ornaments)) {
    ornaments = p.ornaments || []; renderOrnaments(); syncOrnPanel();
  }
  if (document.activeElement !== $('effect')) $('effect').value = p.effect || 'normal';
  $('adAuto').checked = !!(p.ad && p.ad.auto);
  $('adInfo').textContent = p.ad && p.ad.file ? 'Video iklan siap.' : 'Belum ada video iklan.';
  $('previewLabel').textContent = 'kamera ' + picked;
  document.querySelectorAll('[data-layout]').forEach(b =>
    b.classList.toggle('active', b.dataset.layout === p.layout));
  $('cams').innerHTML = state.cams.map(c =>
    '<div class="cam' + (c.online ? '' : ' off') + (p.running && p.main === c.slot ? ' onair' : '') +
    (picked === c.slot ? ' picked' : '') + '" data-slot="' + c.slot + '">' +
    '<img src="' + (c.snapshot || '') + '"><div>Kamera ' + c.slot + (c.online ? '' : ' · kosong') + '</div></div>').join('');
  document.querySelectorAll('.cam').forEach(el => el.onclick = () => {
    picked = Number(el.dataset.slot);
    if (window.innerWidth <= 700 && state.program.running) send('layout'); else refresh();
  });
  if (!$('dest').options.length) {
    $('dest').innerHTML = state.destinations.map(d =>
      '<option value="' + d.id + '">' + d.name + '</option>').join('') +
      (state.destinations.length > 1 ? '<option value="semua">Semua tujuan</option>' : '');
    $('mic').innerHTML = '<option value="0">Mati</option>' +
      [1,2,3,4,5].map(n => '<option value="' + n + '">Kamera ' + n + '</option>').join('');
    $('dest').value = p.dest; $('mode').value = p.mode; $('mic').value = p.mic;
  }
}

// ===== Ornamen, efek, iklan =====
let ornaments = [], selectedOrn = null, ornDirty = false, dragging = false;
function renderOrnaments() {
  const layer = $('ornLayer');
  const rect = layer.getBoundingClientRect();
  layer.innerHTML = ornaments.map(o => {
    const style = 'left:' + (o.x * 100) + '%;top:' + (o.y * 100) + '%;opacity:' + o.opacity +
      (o.type === 'image' ? ';width:' + (o.w * 100) + '%'
        : ';font-size:' + Math.max(10, o.fontSize * rect.height / 720) + 'px');
    const inner = o.type === 'image'
      ? '<img src="/uploads/' + o.file + '?token=' + encodeURIComponent(token) + '">'
      : o.text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return '<div class="orn' + (o.type === 'text' ? ' txt' : '') +
      (selectedOrn === o.id ? ' sel' : '') + '" data-id="' + o.id +
      '" style="' + style + '">' + inner + '</div>';
  }).join('');
  layer.querySelectorAll('.orn').forEach(el => {
    el.onpointerdown = ev => {
      ev.preventDefault();
      selectedOrn = el.dataset.id;
      const orn = ornaments.find(o => o.id === selectedOrn);
      if (!orn) return;
      dragging = true; ornDirty = true;
      const box = layer.getBoundingClientRect();
      const dx = ev.clientX - box.left - orn.x * box.width;
      const dy = ev.clientY - box.top - orn.y * box.height;
      el.setPointerCapture(ev.pointerId);
      el.onpointermove = mv => {
        if (!dragging) return;
        orn.x = Math.min(0.98, Math.max(0, (mv.clientX - box.left - dx) / box.width));
        orn.y = Math.min(0.95, Math.max(0, (mv.clientY - box.top - dy) / box.height));
        el.style.left = (orn.x * 100) + '%'; el.style.top = (orn.y * 100) + '%';
      };
      el.onpointerup = el.onpointercancel = () => {
        dragging = false; syncOrnPanel(); applyOrnaments();
      };
      syncOrnPanel(); renderOrnaments();
    };
  });
}
function syncOrnPanel() {
  const orn = ornaments.find(o => o.id === selectedOrn);
  $('ornPanel').style.display = orn ? 'flex' : 'none';
  if (!orn) return;
  $('ornText').style.display = orn.type === 'text' ? '' : 'none';
  if (document.activeElement !== $('ornText')) $('ornText').value = orn.text || '';
  $('ornSize').value = orn.type === 'image' ? Math.round(orn.w * 100) : Math.round(orn.fontSize);
  $('ornOpacity').value = Math.round(orn.opacity * 100);
  $('ornVisible').textContent = orn.visible ? 'Sembunyikan' : 'Tampilkan';
}
async function applyOrnaments() {
  const r = await api('/api/ornaments', { ornaments, apply: true });
  ornDirty = false;
  $('status').textContent = r.ok ? 'Ornamen diterapkan.' : ('Gagal: ' + (r.error || ''));
  renderOrnaments(); syncOrnPanel();
}
$('addText').onclick = () => {
  const text = prompt('Teks ornamen:', 'GLANG GLONG');
  if (!text) return;
  const orn = { id: 'orn' + Date.now(), type: 'text', text, file: null,
    x: 0.04, y: 0.82, w: 0.3, fontSize: 40, opacity: 1, visible: true };
  ornaments.push(orn); selectedOrn = orn.id; ornDirty = true;
  renderOrnaments(); syncOrnPanel(); applyOrnaments();
};
$('addImage').onclick = () => $('imageFile').click();
async function uploadFile(kind, file) {
  $('status').textContent = 'Mengupload ' + file.name + '...';
  const res = await fetch('/api/upload?kind=' + kind, { method: 'POST',
    headers: { 'X-Token': token, 'X-Filename': file.name }, body: file });
  const r = await res.json();
  $('status').textContent = r.ok ? 'Upload selesai.' : ('Upload gagal: ' + (r.error || ''));
  return r;
}
$('imageFile').onchange = async ev => {
  const file = ev.target.files[0]; ev.target.value = '';
  if (!file) return;
  const r = await uploadFile('image', file);
  if (!r.ok) return;
  const orn = { id: 'orn' + Date.now(), type: 'image', text: '', file: r.file,
    x: 0.04, y: 0.05, w: 0.22, fontSize: 40, opacity: 1, visible: true };
  ornaments.push(orn); selectedOrn = orn.id; ornDirty = true;
  renderOrnaments(); syncOrnPanel(); applyOrnaments();
};
$('ornText').onchange = () => {
  const orn = ornaments.find(o => o.id === selectedOrn);
  if (orn) { orn.text = $('ornText').value; ornDirty = true; renderOrnaments(); applyOrnaments(); }
};
$('ornSize').oninput = () => {
  const orn = ornaments.find(o => o.id === selectedOrn);
  if (!orn) return;
  if (orn.type === 'image') orn.w = Number($('ornSize').value) / 100;
  else orn.fontSize = Number($('ornSize').value);
  ornDirty = true; renderOrnaments();
};
$('ornSize').onchange = () => applyOrnaments();
$('ornOpacity').oninput = () => {
  const orn = ornaments.find(o => o.id === selectedOrn);
  if (orn) { orn.opacity = Number($('ornOpacity').value) / 100; ornDirty = true; renderOrnaments(); }
};
$('ornOpacity').onchange = () => applyOrnaments();
$('ornVisible').onclick = () => {
  const orn = ornaments.find(o => o.id === selectedOrn);
  if (orn) { orn.visible = !orn.visible; ornDirty = true; renderOrnaments(); syncOrnPanel(); applyOrnaments(); }
};
$('ornDelete').onclick = () => {
  ornaments = ornaments.filter(o => o.id !== selectedOrn);
  selectedOrn = null; ornDirty = true;
  renderOrnaments(); syncOrnPanel(); applyOrnaments();
};
$('effect').onchange = async () => {
  const r = await api('/api/effect', { effect: $('effect').value });
  $('status').textContent = r.ok ? 'Efek diterapkan.' : ('Gagal: ' + (r.error || ''));
};
$('uploadAd').onclick = () => $('adFile').click();
$('adFile').onchange = async ev => {
  const file = ev.target.files[0]; ev.target.value = '';
  if (file) { await uploadFile('ad', file); refresh(); }
};
$('playAd').onclick = async () => {
  const r = await api('/api/ad', { action: 'play' });
  $('status').textContent = r.ok ? 'Iklan tayang.' : ('Gagal: ' + (r.error || ''));
  refresh();
};
$('backCam').onclick = async () => {
  const r = await api('/api/ad', { action: 'back' });
  $('status').textContent = r.ok ? 'Kembali ke kamera.' : ('Gagal: ' + (r.error || ''));
  refresh();
};
$('adAuto').onchange = async () => {
  await api('/api/ad', { action: 'auto', auto: $('adAuto').checked });
};

refresh(); setInterval(refresh, 1000);
</script></body></html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/' || url.pathname === '/kamera') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(page);
    return;
  }
  if (url.pathname === '/kontrol') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(controlPage);
    return;
  }
  if (url.pathname === '/api/state') {
    if (!tokenMatches(req.headers['x-token'])) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'token salah' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(programState()));
    return;
  }
  if (url.pathname === '/api/program' && req.method === 'POST') {
    if (!tokenMatches(req.headers['x-token'])) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'token salah' }));
      return;
    }
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 10000) req.destroy(); });
    req.on('end', () => {
      let msg = {};
      try { msg = JSON.parse(body); } catch (_) {}
      if (['full', 'pip', 'side', 'grid', 'scene', 'ad'].includes(msg.layout)) program.layout = msg.layout;
      if (msg.main >= 1 && msg.main <= 5) program.main = msg.main;
      if (msg.mic >= 0 && msg.mic <= 5) program.mic = msg.mic;
      if (msg.dest) program.dest = msg.dest;
      if (PRESETS[msg.mode]) program.mode = msg.mode;
      let result = { ok: true };
      if (msg.action === 'stop') stopProgram();
      else if (msg.action === 'start' || msg.action === 'layout') result = startProgram();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(result));
    });
    return;
  }


  // ===== Ornamen, efek, video iklan =====
  const jsonReply = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  const needToken = () => {
    if (tokenMatches(req.headers['x-token'])) return true;
    jsonReply(401, { ok: false, error: 'token salah' });
    return false;
  };
  const readJson = (limit, cb) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > limit) req.destroy(); });
    req.on('end', () => { let msg = {}; try { msg = JSON.parse(body); } catch (_) {} cb(msg); });
  };
  if (url.pathname === '/api/upload' && req.method === 'POST') {
    if (!needToken()) return;
    const kind = url.searchParams.get('kind');
    const rawName = String(req.headers['x-filename'] || '');
    const ext = (rawName.match(/\.([a-zA-Z0-9]+)$/) || [])[1]?.toLowerCase() || '';
    const allowed = kind === 'image' ? ['png', 'jpg', 'jpeg', 'webp', 'gif']
      : kind === 'ad' ? ['mp4', 'webm', 'mov'] : [];
    const maxBytes = kind === 'image' ? 5 * 1024 * 1024 : 100 * 1024 * 1024;
    if (!allowed.includes(ext)) {
      jsonReply(400, { ok: false, error: 'Jenis file tidak didukung: .' + ext });
      req.resume(); return;
    }
    const fileName = (kind === 'image' ? 'img-' : 'ad-') +
      crypto.randomBytes(6).toString('hex') + '.' + ext;
    const filePath = path.join(UPLOAD_DIR, fileName);
    const out = fs.createWriteStream(filePath);
    let size = 0, tooBig = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) { tooBig = true; req.destroy(); out.destroy(); }
      else out.write(chunk);
    });
    req.on('end', () => out.end(() => {
      if (tooBig || !size) {
        try { fs.unlinkSync(filePath); } catch (_) {}
        jsonReply(400, { ok: false, error: tooBig ? 'File terlalu besar.' : 'File kosong.' });
        return;
      }
      if (kind === 'ad') {
        if (program.adFile && program.adFile !== fileName) {
          try { fs.unlinkSync(path.join(UPLOAD_DIR, program.adFile)); } catch (_) {}
        }
        program.adFile = fileName;
        program.adHasAudio = probeHasAudio(filePath);
        saveState();
        if (program.running && program.layout === 'ad') startProgram();
      }
      jsonReply(200, { ok: true, file: fileName, size });
    }));
    req.on('error', () => { try { fs.unlinkSync(filePath); } catch (_) {} });
    return;
  }
  if (url.pathname === '/api/ornaments' && req.method === 'POST') {
    if (!needToken()) return;
    readJson(50000, msg => {
      const clamp = (v, lo, hi, dflt) => {
        const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
      };
      const list = Array.isArray(msg.ornaments) ? msg.ornaments.slice(0, 20) : [];
      program.ornaments = list.map((o, i) => ({
        id: /^[a-zA-Z0-9_-]{1,32}$/.test(o.id || '') ? o.id : 'orn' + Date.now() + i,
        type: o.type === 'image' ? 'image' : 'text',
        text: String(o.text || '').slice(0, 120),
        file: /^[a-zA-Z0-9._-]+$/.test(o.file || '') ? o.file : null,
        x: clamp(o.x, 0, 0.98, 0.05), y: clamp(o.y, 0, 0.95, 0.05),
        w: clamp(o.w, 0.03, 1, 0.22),
        fontSize: clamp(o.fontSize, 14, 120, 40),
        opacity: clamp(o.opacity, 0.1, 1, 1),
        visible: o.visible !== false
      })).filter(o => o.type === 'text' ? o.text : o.file);
      saveState();
      let result = { ok: true, ornaments: program.ornaments };
      if (msg.apply && program.running) result = { ...startProgram(), ornaments: program.ornaments };
      jsonReply(200, result);
    });
    return;
  }
  if (url.pathname === '/api/effect' && req.method === 'POST') {
    if (!needToken()) return;
    readJson(10000, msg => {
      if (EFFECTS[msg.effect] === undefined) {
        jsonReply(400, { ok: false, error: 'Efek tidak dikenal.' }); return;
      }
      program.effect = msg.effect;
      saveState();
      jsonReply(200, program.running ? startProgram() : { ok: true });
    });
    return;
  }
  if (url.pathname === '/api/ad' && req.method === 'POST') {
    if (!needToken()) return;
    readJson(10000, msg => {
      if (msg.action === 'auto') {
        program.adAuto = !!msg.auto; saveState();
        jsonReply(200, { ok: true, auto: program.adAuto }); return;
      }
      if (msg.action === 'play') { jsonReply(200, enterAd(false)); return; }
      if (msg.action === 'back') { jsonReply(200, exitAd()); return; }
      jsonReply(400, { ok: false, error: 'Aksi iklan tidak dikenal.' });
    });
    return;
  }
  const uploadMatch = url.pathname.match(/^\/uploads\/([a-zA-Z0-9._-]+)$/);
  if (uploadMatch) {
    if (!tokenMatches(url.searchParams.get('token'))) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      res.end('token salah\n'); return;
    }
    const types = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
      webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4',
      webm: 'video/webm', mov: 'video/quicktime' };
    const ext = uploadMatch[1].split('.').pop().toLowerCase();
    if (!types[ext]) { res.writeHead(404); res.end(); return; }
    try {
      const filePath = path.join(UPLOAD_DIR, uploadMatch[1]);
      const size = fs.statSync(filePath).size;
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (range && (range[1] || range[2])) {
        let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
        let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        if (start > end || start >= size) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + size }); res.end(); return;
        }
        res.writeHead(206, { 'Content-Type': types[ext], 'Cache-Control': 'no-store',
          'Accept-Ranges': 'bytes', 'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
          'Content-Length': end - start + 1 });
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
      const data = fs.readFileSync(filePath);
      res.writeHead(200, { 'Content-Type': types[ext], 'Cache-Control': 'no-store',
        'Accept-Ranges': 'bytes', 'Content-Length': data.length });
      res.end(data);
    } catch (_) { res.writeHead(404); res.end(); }
    return;
  }

  const camMatch = url.pathname.match(/^\/cam\/([1-5])\.m3u8$/);
  const segMatch = url.pathname.match(/^\/cam\/([1-5])\/(seg\d+\.ts)$/);
  if (camMatch || segMatch) {
    if (!tokenMatches(url.searchParams.get('token'))) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      res.end('token salah\n');
      return;
    }
    const slot = Number((camMatch || segMatch)[1]);
    if (camMatch) {
      let playlist;
      try { playlist = fs.readFileSync(hlsDir(slot) + '/index.m3u8', 'utf8'); }
      catch (_) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('kamera belum online\n');
        return;
      }
      const tok = encodeURIComponent(url.searchParams.get('token'));
      playlist = playlist.split('\n').map(line =>
        line.endsWith('.ts') ? '/cam/' + slot + '/' + line + '?token=' + tok : line).join('\n');
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
      res.end(playlist);
      return;
    }
    try {
      const data = fs.readFileSync(hlsDir(slot) + '/' + segMatch[2]);
      res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' });
      res.end(data);
    } catch (_) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('segmen tidak ada\n');
    }
    return;
  }
  if (url.pathname === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      ok: true, uptimeSec: Math.floor(process.uptime()),
      liveActive: program.running, mode: activeMode, dest: activeDest,
      destinations: DESTINATIONS.map(d => d.name),
      camsOnline: onlineSlots(), layout: program.layout, main: program.main
    }));
    return;
  }
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok\n');
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found\n');
});

const wss = new WebSocketServer({ noServer: true });
let activeSocket = null;
let activeMode = null;
let activeDest = null;
let lastTargets = [DESTINATIONS[0]];

function tokenMatches(value) {
  const a = Buffer.from(String(value || ''));
  const b = Buffer.from(ACCESS_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/ingest' || !tokenMatches(url.searchParams.get('token'))) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
});

wss.on('connection', ws => {
  let slot = null;
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      const cam = slot && cams.get(slot);
      if (cam && cam.hls && cam.hls.stdin.writable) cam.hls.stdin.write(data);
      if (cam && cam.accepting && cam.writer && cam.writer.writable) cam.writer.write(data);
      return;
    }
    let msg;
    try { msg = JSON.parse(data.toString()); } catch (_) { return; }
    if (msg.type === 'start') {
      slot = Math.min(5, Math.max(1, Number(msg.slot) || 1));
      const old = cams.get(slot);
      if (old && old.ws !== ws) { try { old.ws.close(1012, 'slot dipakai HP lain'); } catch (_) {} }
      if (old) stopCamHls(old);
      cams.set(slot, { ws, mime: msg.mimeType || '', snapshot: old ? old.snapshot : null, writer: null, accepting: false, hls: null, lastSeen: Date.now() });
      startCamHls(slot);
      ws.send('Masuk slot kamera ' + slot + '. Atur live dari halaman /kontrol.');
      if (program.running && program.layout === 'ad' && program.adAutoActive) {
        console.log('Kamera', slot, 'kembali online, program keluar dari iklan otomatis');
        exitAd();
      }
      console.log('Kamera slot', slot, 'online. Online:', onlineSlots().join(','));
      return;
    }
    if (msg.type === 'snapshot' && slot && cams.has(slot) &&
        typeof msg.img === 'string' && msg.img.startsWith('data:image/jpeg') && msg.img.length < 200000) {
      cams.get(slot).snapshot = msg.img;
      cams.get(slot).lastSeen = Date.now();
      return;
    }
    if (msg.type === 'header' && slot && cams.has(slot)) {
      cams.get(slot).accepting = true;
      startCamHls(slot);
      return;
    }
    if (msg.type === 'scene' && program.running) {
      program.layout = 'scene';
      startProgram();
    }
  });
  const cleanup = () => {
    if (slot && cams.get(slot) && cams.get(slot).ws === ws) {
      const cam = cams.get(slot);
      if (cam.writer) { try { cam.writer.destroy(); } catch (_) {} }
      stopCamHls(cam);
      cams.delete(slot);
      fallbackAfterCamLoss(slot);
      console.log('Kamera slot', slot, 'keluar. Online:', onlineSlots().join(',') || '-');
    }
  };
  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('Live cloud siap: kamera http://127.0.0.1:' + PORT + '/kamera, kontrol http://127.0.0.1:' + PORT + '/kontrol');
});
