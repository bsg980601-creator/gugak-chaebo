# 국악채보 (시험판)

국악기 연주를 듣고 **오선보와 정간보**로 받아적는 웹앱입니다. 설치 없이 브라우저에서 돌아갑니다.

**써보기: https://bsg980601-creator.github.io/gugak-chaebo/** (크롬 권장)

> 아직 시험판입니다. 받아적은 악보는 손으로 다듬어야 합니다.

## 시연 영상
[![해금 아리랑을 받아적고 비올라 소리로 다시 연주하는 화면](demo/haegeum-arirang.jpg)](https://bsg980601-creator.github.io/gugak-chaebo/demo/haegeum-arirang.mp4)

그림을 누르면 영상이 열립니다. 실제 해금 연주, 앱이 비올라 소리로 다시 연주한 것, 둘을 동시에 튼 것 순서입니다.

## 할 수 있는 것
- 장단에 맞춘 메트로놈을 켜고 연주하면, 첫 소리를 1박으로 잡습니다.
- 마이크로 연주하거나 음원 파일을 넣으면 악보로 받아적습니다.
- 대금·소금·단소·피리·태평소·해금·아쟁·가야금·거문고·노래에 맞춘 설정, 진양조부터 휘모리까지의 장단과 일반 박자를 지원합니다.
- 악보를 «뼈대만 · 읽기 쉽게 · 들린 그대로» 가운데 골라 볼 수 있습니다. 떨거나 흘리는 음은 음표로 쪼개지 않고 부호로 적습니다.
- 음표를 옮기고 나누고 잇고, 요성·퇴성·추성 같은 시김새를 붙입니다.
- 받아적은 악보를 원래 연주의 농현과 밀고 당김 그대로, 또는 악보 박자대로 들려줍니다.
- PDF, MusicXML, MIDI, WAV로 내보냅니다.

## 아직 부족한 점
- 음이 많고 빠른 가락은 악보가 아직 빽빽합니다.
- 시김새 부호는 악보집마다 다른 관례를 다 따르지 못합니다.
- 거문고와 가야금의 낮은 줄은 옥타브를 틀리게 적는 자리가 있습니다.
- 실제 악기를 마이크 앞에서 연주하는 시험이 충분하지 않습니다.
- 한 번에 한 음만 나는 연주용입니다. 반주나 합주는 받아적지 못합니다.

## 개인정보
녹음과 악보는 쓰는 사람의 브라우저 안에만 저장되고, 앱은 녹음을 서버로 보내지 않습니다.

## 내 컴퓨터에서 돌리기
```bash
python3 serve.py 8877   # http://localhost:8877
```
빌드 과정은 없습니다. `dsp.js` 음높이 분석 · `score.js` 악보화와 내보내기 · `engrave.js` 읽기 쉬운 악보로 정리 · `perf.js` 연주대로 재생 · `app.js` 화면.

## 라이선스
앱 코드는 [MIT](LICENSE)입니다. 함께 든 것은 각자의 라이선스를 따릅니다.
- [VexFlow](https://github.com/0xfe/vexflow): MIT (`vendor/LICENSE-vexflow`)
- 피아노 소리: Salamander Grand Piano, Alexander Holm, [CC BY 3.0](http://creativecommons.org/licenses/by/3.0/) (`vendor/piano/CREDITS.txt`)
- 서양악기 소리: FluidR3 GM, Frank Wen, [MIDI.js Soundfonts](https://github.com/gleitz/midi-js-soundfonts), CC BY 3.0 (`vendor/west/CREDITS.txt`)
- 시연 영상의 해금 소리: 국립국악원 «국악기 디지털음원» 해금 악구 «아리랑», 공공누리 제1유형(출처표시). 이 음원을 바탕으로 앱이 비올라 소리를 만들었습니다.
