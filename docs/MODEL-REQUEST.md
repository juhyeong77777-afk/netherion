# 새 3D 모델(GLB) 만들기 안내

제르칸 같은 모델은 이미지나 글로 3D를 만들어 주는 사이트에서 만들 수 있습니다. 예: Meshy(meshy.ai), Tripo(tripo3d.ai).
모델 파일만 만들어 주시면 뼈대, 모션, 스킬 이펙트, 소리는 제가 붙여서 게임에 넣습니다.

## 1. 만드는 방법 (Meshy 기준)
1. 사이트에 구글 계정으로 가입합니다. 무료 크레딧은 한정되어 있어서, 개수가 많으면 유료 요금제가 필요할 수 있습니다.
2. 아래 표의 **영어 문장**을 그대로 붙여 넣어 만듭니다.
   - 사이트에서 이름은 "Text to 3D"입니다.
   - 콘셉트 그림이 있으면 "Image to 3D"에 그림을 넣는 쪽이 더 비슷하게 나옵니다.
3. 몇 개의 후보 중 마음에 드는 것을 고르고 텍스처까지 만듭니다.
4. 아래 설정으로 내려받습니다.

| 항목 | 설정 |
|---|---|
| 파일 형식 | **GLB** (텍스처 포함) |
| 자세 | 사람 모양은 **T자 자세**(팔을 옆으로 벌림). 사이트에 "T-pose" 또는 "A-pose" 옵션이 있으면 켭니다. |
| 폴리곤 수 | 잡몹 1만~2만, 보스 3만~5만 ("Target polycount" 설정) |
| 리깅·애니메이션 | **끔**. 뼈대와 동작은 제가 게임 형식에 맞춰 붙입니다. |
| 파일 이름 | 표의 **파일 이름** 그대로. 예: `eclipseSentinel.glb` |
| 저장 위치 | `D:\다운로드
etherion_models\` 폴더 하나에 모아 주세요 |

한 번에 다 만들 필요는 없습니다. 1순위 4개만 먼저 주시면 바로 작업을 시작합니다.

모든 문장 끝에는 다음을 붙이세요:
`, full body, T-pose, game character, dark fantasy, hand-painted PBR texture, clean silhouette`
(이 문장을 아래에서는 **[공통]**이라고 부릅니다.)

## 2. 1순위 — 6챕터 잡몹 4종

| 파일 이름 | 이름 | 붙여 넣을 문장 |
|---|---|---|
| `eclipseSentinel.glb` | 일식 수호자 | `Eclipse Sentinel, heavy armored knight, broad plate armor, asymmetric shoulders (left pauldron radiant gold, right pauldron cracked black obsidian), large tower shield half gold half black, horned closed helmet` + [공통] |
| `twilightBlade.glb` | 황혼 검객 | `Twilight Blade, slim agile swordsman, long curved sword, tattered purple and gold cape, half mask, light leather armor with silver trim` + [공통] |
| `dualWisp.glb` | 명암 정령 | `Dual Wisp, floating spirit made of intertwined white light and black shadow, no legs, flowing energy tail, two orbiting orbs (one bright one dark), ethereal` + `, full body, game creature, dark fantasy, hand-painted PBR texture` |
| `eclipseOracle.glb` | 반타락 예언자 | `Eclipse Oracle, robed prophet, mask half white porcelain half corrupted black cracked, long flowing robe, tall staff with eclipse ring, floating relic charms` + [공통] |

## 3. 2순위 — 7챕터 새끼용 4종
용은 T자 대신 **네 다리로 서서 날개를 옆으로 편 자세**로 만듭니다. 문장 끝에는 [공통] 대신 `, full body, wings spread, standing on four legs, game creature, hand-painted PBR texture`를 붙입니다.

| 파일 이름 | 이름 | 붙여 넣을 문장 |
|---|---|---|
| `lesserDragon.glb` | 새끼용 | `Young dragon, small sleek body, long neck and tail, membrane wings, dark red scales` |
| `emberDrake.glb` | 용암 새끼용 | `Ember drake, young dragon with cracked lava scales, glowing orange fissures, smoking nostrils` |
| `stormDrake.glb` | 폭풍 새끼용 | `Storm drake, young pale blue dragon, lightning streaks on wings, sleek aerodynamic body` |
| `abyssDrake.glb` | 심연 새끼용 | `Abyss drake, young dark purple dragon, void crystals on spine, glowing violet eyes` |

## 4. 3순위 — 4~7챕터 보스 12명
지금은 1~3챕터 보스 모델을 빌려 쓰고 있어서 생김새가 겹칩니다.

**보스는 그림으로 만드세요.** 보내 주신 콘셉트 그림을 보스별로 잘라 `D:\다운로드\netherion_models\보스그림\` 에 넣어 두었습니다.
- `파일이름.png`: 받침대 위 전신 모습 하나만 자른 것. 사이트의 "Image to 3D"에 이 파일을 넣습니다.
- `파일이름_전체.png`: 얼굴 확대와 앞·옆·뒤 모습이 다 있는 원래 칸. 참고용입니다.
- 그림이 작아서 결과가 흐리면, 아래 영어 문장을 함께 넣거나 "Text to 3D"로 만듭니다.

| 파일 이름 | 이름 | 붙여 넣을 문장 |
|---|---|---|
| `frostwarden.glb` | 광명의 마도사 루미엘 | `Lumiel, archmage of radiance, white and gold robes, halo crown, glowing light tome, long silver hair` + [공통] |
| `frostqueen.glb` | 성검의 기사 레오른 | `Leorn, holy sword knight, ornate white gold plate armor, huge glowing greatsword, flowing white cape` + [공통] |
| `nibel.glb` | 빛의 신 솔라리스 | `Solaris, god of light, radiant golden armor, sun disc behind head, six light wings, majestic` + [공통] |
| `sandgiant.glb` | 흑철의 전사 모르간 | `Morgan, black iron warrior, spiked black steel armor, long greatsword, torn crimson cape, long dark hair` + [공통] |
| `duskstalker.glb` | 그림자 암살자 녹스 | `Nox, female shadow assassin, purple hood and face mask, twin curved violet blades, tattered dark cloak` + [공통] |
| `raon.glb` | 흑마법사 아바돈 | `Abaddon, hooded dark necromancer, spiked black and violet robes, glowing purple ghost skulls floating around hands` + [공통] |
| `voidguard.glb` | 명암술사 에퀴녹스 | `Equinox, light and dark sorcerer, body split vertically half radiant white half shadow black, twin orbs` + [공통] |
| `riftbeast.glb` | 쌍극의 마녀 베스페라 | `Vespera, twin-pole witch, pink and violet dress, half angel wing half demon wing, crescent staff` + [공통] |
| `nemesis.glb` | 일식의 대마도사 네메시스 | `Nemesis, eclipse archmage, half corrupted design, one side golden holy, other side black corrupted, eclipse halo` + [공통] |
| `doomknight.glb` | 용암의 지룡 이그니스 | `Ignis, wingless lava dragon beast on four legs, black rock spikes on back, glowing magma cracks, long tail` + `, full body, standing on four legs, game creature, hand-painted PBR texture` |
| `judicator.glb` | 폭풍의 천룡 아스트라 | `Astra, slender silver-white storm dragon standing upright, huge bat-like wings with blue lightning, gold horns` + 용 문장 끝 |
| `erebos.glb` | 심연종말룡 아포크리온 | `Apocrion, colossal horned abyss dragon-demon seated on a throne-like body, many writhing tentacles, small wings, glowing purple core` + `, game boss, hand-painted PBR texture` |

## 5. 4순위 — 4~5챕터 특수 잡몹
지금은 저폴리 기본 모양 4개(500~900면)를 색만 바꿔 같이 쓰고 있습니다. 하나씩 바꿀수록 좋아집니다.

| 파일 이름 | 이름 | 붙여 넣을 문장 |
|---|---|---|
| `darkKnight.glb` | 암흑 기사 | `Dark knight, black spiked armor, broadsword, purple glow` + [공통] |
| `darkArcher.glb` | 암흑 궁수 | `Dark archer, hooded, recurve bow, light dark armor, blue glow` + [공통] |
| `darkMage.glb` | 암흑 마법사 | `Dark mage, violet robes, crooked staff, glowing runes` + [공통] |
| `darkGuard.glb` | 암흑 마병 | `Dark spearman, steel helmet, long spear, dark blue armor` + [공통] |
| `shieldling.glb` | 방패병 | `Shield bearer, stocky soldier, big round bronze shield, short sword` + [공통] |
| `timeAdept.glb` | 시간술사 | `Time adept, robed mage, golden clock gears floating around, hourglass staff` + [공통] |
| `twinSpirit.glb` | 쌍둥이 정령 | `Twin spirits, two small floating wisps joined by a ribbon of light` + `, full body, game creature, hand-painted PBR texture` |
| `summoner.glb` | 소환사 | `Summoner, brown robes, bone staff, floating summoning circle` + [공통] |
| `lurker.glb` | 잠복자 | `Lurker, crouching rogue, green hood, dagger, camouflage cloak` + [공통] |

## 6. 지금 상태
- 영웅 20명과 1~3챕터 보스 9명은 이미 제르칸과 같은 방식의 모델이 있습니다(텍스처, 17개 뼈대, 동작 6개). 영웅은 제가 렌더링으로 무기·관절 오류를 점검해 고칩니다.
- 1~3챕터 잡몹 대부분은 텍스처 모델이 있습니다. 위 4순위 잡몹만 저폴리입니다.
- 소리와 스킬 이펙트는 모델과 상관없이 제가 바로 작업할 수 있습니다.
