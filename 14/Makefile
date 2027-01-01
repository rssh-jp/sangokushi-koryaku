.PHONY: update-officers

update-officers:
	node scripts/update-officers.js
	cd .. && node --test 14/app.test.js 14/scripts/build-officers.test.js 14/scripts/update-officers.test.js || { echo 'テストに失敗しました。生成済みのデータを確認してください。' >&2; exit 1; }
