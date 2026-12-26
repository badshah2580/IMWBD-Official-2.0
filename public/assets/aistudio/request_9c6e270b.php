<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }
/**
 * Viewer requests: a visitor asks for a movie / series, the theme imports it by itself (TMDB / IMDb, then the
 * existing source-site link sync) and publishes it when download links were found. Normally within ~5 minutes.
 * Requests are kept in a hidden post type; a one-minute cron plus a background kick on every request does the work.
 */

add_action( 'init', function () {
	register_post_type( 'imwbd_req', array( 'public' => false, 'show_ui' => false, 'rewrite' => false, 'supports' => array( 'title' ) ) );
	if ( imwbd_req_on() && ! wp_next_scheduled( 'imwbd_req_tick' ) ) { wp_schedule_event( time() + 30, 'imwbd_min', 'imwbd_req_tick' ); }
} );
add_filter( 'cron_schedules', function ( $s ) { $s['imwbd_min'] = array( 'interval' => 60, 'display' => 'Every minute' ); return $s; } );
add_action( 'imwbd_req_tick', 'imwbd_req_tick' );

function imwbd_req_on() { return imwbd_opt( 'req_on', '1' ) === '1'; }
function imwbd_req_key() { return wp_hash( 'imwbd_req_kick' ); }
function imwbd_req_norm( $s ) {
	$s = strtolower( remove_accents( (string) $s ) );
	$s = preg_replace( '/\(?\b(?:19|20)\d{2}\b\)?/', ' ', $s );
	return trim( preg_replace( '/[^a-z0-9\x{0980}-\x{09FF}]+/u', ' ', $s ) );
}
function imwbd_req_ip() {
	$ip = isset( $_SERVER['HTTP_CF_CONNECTING_IP'] ) ? $_SERVER['HTTP_CF_CONNECTING_IP'] : ( isset( $_SERVER['REMOTE_ADDR'] ) ? $_SERVER['REMOTE_ADDR'] : '' );
	return md5( $ip . wp_salt() );
}

/** The Request page (created once, holds the shortcode). */
function imwbd_req_url() {
	$id = (int) get_option( 'imwbd_req_page' );
	if ( ! $id || ! get_post( $id ) || get_post_status( $id ) !== 'publish' ) {
		$id = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Request', 'post_name' => 'request', 'post_content' => '[imwbd_request]' ) );
		if ( $id && ! is_wp_error( $id ) ) { update_option( 'imwbd_req_page', $id ); } else { return home_url( '/' ); }
	}
	return get_permalink( $id );
}

/* ---------- form ---------- */
function imwbd_req_form( $compact = false ) {
	if ( ! imwbd_req_on() ) { return ''; }
	static $n = 0; $n++;
	$q = ( $compact && is_search() ) ? get_search_query() : '';
	ob_start(); ?>
	<form class="rqf<?php echo $compact ? ' rqc' : ''; ?>" onsubmit="return false" data-ajax="<?php echo esc_url( admin_url( 'admin-ajax.php' ) ); ?>">
		<div class="rqi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.5v5l4.5-2.5z" fill="currentColor"/></svg></div>
		<h3><?php echo $compact ? 'Not found? Request it' : 'Request a movie or series'; ?><small>পছন্দের মুভি বা সিরিজ রিকুয়েস্ট করুন</small></h3>
		<p class="rqn"><?php esc_html_e( 'We will add it for you, usually within 5 minutes. Stay on this page to see when it is ready.', 'imwbd' ); ?></p>
		<div class="rqr">
			<input type="text" name="t" maxlength="120" required placeholder="<?php esc_attr_e( 'Name (and year) or IMDb link - e.g. Inception 2010', 'imwbd' ); ?>" value="<?php echo esc_attr( $q ); ?>">
			<select name="k"><option value="movies"><?php esc_html_e( 'Movie', 'imwbd' ); ?></option><option value="tvshows"><?php esc_html_e( 'Series / Anime', 'imwbd' ); ?></option></select>
			<input type="text" name="hp" value="" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px;opacity:0" aria-hidden="true">
			<button type="submit" class="btn pri"><?php esc_html_e( 'Request', 'imwbd' ); ?></button>
		</div>
		<div class="rqs" aria-live="polite"></div>
	</form>
	<?php if ( $n === 1 ) : ?>
	<script>
	(function(){
	document.querySelectorAll('.rqf').forEach(function(f){
	 var st=f.querySelector('.rqs'),btn=f.querySelector('button'),ts=Date.now(),timer=null,tries=0;
	 function say(h,c){st.className='rqs '+(c||'');st.innerHTML=h}
	 function busy(t){say('<span class="rqt"><span class="rqd"></span><span>'+esc(t)+'</span></span>','')}
	 function open(u,l){say('<a class="rqb" href="'+esc(u)+'">'+l+'</a>','ok')}
	 function esc(s){var d=document.createElement('div');d.textContent=s;return d.innerHTML}
	 function post(d){var fd=new FormData();for(var k in d){fd.append(k,d[k])}return fetch(f.dataset.ajax,{method:'POST',body:fd,credentials:'same-origin'}).then(function(r){return r.json()})}
	 function poll(id,t){clearTimeout(timer);timer=setTimeout(function(){tries++;
	  post({action:'imwbd_req_status',id:id,t:t}).then(function(j){var d=j&&j.data?j.data:{};
	   if(d.state==='done'){btn.disabled=false;open(d.url,'\u25B6 Ready! Open it now \u2192');return}
	   if(d.state==='failed'){btn.disabled=false;say(esc(d.msg||'Sorry, we could not find this one.'),'bad');return}
	   if(tries>80){btn.disabled=false;say('Still working on it. Please check back in a few minutes.','');return}
	   busy(d.msg||'Working on it... this usually takes a few minutes.');poll(id,t)
	  }).catch(function(){poll(id,t)})},tries?15000:4000)}
	 f.addEventListener('submit',function(e){e.preventDefault();var t=f.t.value.trim();if(t.length<2){return}
	  btn.disabled=true;busy('Sending...');tries=0;
	  post({action:'imwbd_req_submit',t:t,k:f.k.value,hp:f.hp.value,ts:ts}).then(function(j){var d=j&&j.data?j.data:{};
	   if(!j.success){btn.disabled=false;say(esc(d.msg||'Error, please try again.'),'bad');return}
	   if(d.state==='exists'){btn.disabled=false;say('<span class="rqx">Already on the site: '+esc(d.title)+'</span>','');st.insertAdjacentHTML('beforeend','<a class="rqb" href="'+esc(d.url)+'">\u25B6 Open it now \u2192</a>');return}
	   busy(d.msg||'Request received.');poll(d.id,d.t)
	  }).catch(function(){btn.disabled=false;say('Network error, please try again.','bad')})});
	});})();
	</script>
	<?php endif;
	return ob_get_clean();
}
add_shortcode( 'imwbd_request', function () { return imwbd_req_form( false ); } );

/* ---------- submit / status / kick (public ajax) ---------- */
foreach ( array( 'imwbd_req_submit', 'imwbd_req_status', 'imwbd_req_kick' ) as $a ) {
	add_action( 'wp_ajax_nopriv_' . $a, $a ); add_action( 'wp_ajax_' . $a, $a );
}
function imwbd_req_submit() {
	if ( ! imwbd_req_on() ) { wp_send_json_error( array( 'msg' => 'Requests are closed.' ) ); }
	if ( ! empty( $_POST['hp'] ) || ( isset( $_POST['ts'] ) && ( time() * 1000 - (int) $_POST['ts'] ) < 1500 ) ) { wp_send_json_error( array( 'msg' => 'Please try again.' ) ); }
	$t = isset( $_POST['t'] ) ? trim( preg_replace( '/\s+/', ' ', sanitize_text_field( wp_unslash( $_POST['t'] ) ) ) ) : '';
	$k = ( isset( $_POST['k'] ) && $_POST['k'] === 'tvshows' ) ? 'tvshows' : 'movies';
	if ( mb_strlen( $t ) < 2 || mb_strlen( $t ) > 120 ) { wp_send_json_error( array( 'msg' => 'Please type the name of the movie or series.' ) ); }
	$by_id = (bool) preg_match( '~tt\d{6,}|themoviedb\.org|imdb\.com~i', $t );
	// already on the site?
	if ( ! $by_id ) {
		$n = imwbd_req_norm( $t );
		$qq = new WP_Query( array( 's' => preg_replace( '/\(?\b(?:19|20)\d{2}\b\)?/', '', $t ), 'post_type' => $k, 'post_status' => 'publish', 'posts_per_page' => 8, 'no_found_rows' => true ) );
		foreach ( $qq->posts as $p ) { if ( $n !== '' && imwbd_req_norm( $p->post_title ) === $n ) { wp_send_json_success( array( 'state' => 'exists', 'url' => get_permalink( $p ), 'title' => $p->post_title ) ); } }
	}
	// same request already in the queue?
	$dup = get_posts( array( 'post_type' => 'imwbd_req', 'numberposts' => 1, 'fields' => 'ids', 'date_query' => array( array( 'after' => '7 days ago' ) ), 'meta_query' => array( array( 'key' => '_n', 'value' => md5( imwbd_req_norm( $t ) . $k ) ), array( 'key' => '_st', 'value' => 'failed', 'compare' => '!=' ) ) ) );
	if ( $dup ) { $id = (int) $dup[0]; imwbd_req_kick_bg(); wp_send_json_success( array( 'state' => 'pending', 'id' => $id, 't' => substr( wp_hash( 'rq' . $id ), 0, 12 ), 'msg' => 'This request is already in progress.' ) ); }
	// limits
	$ip = imwbd_req_ip(); $key = 'imwbd_rq_' . $ip; $c = (int) get_transient( $key );
	if ( $c >= max( 1, (int) imwbd_opt( 'req_limit', '5' ) ) ) { wp_send_json_error( array( 'msg' => 'Too many requests. Please try again later.' ) ); }
	$open = count( get_posts( array( 'post_type' => 'imwbd_req', 'numberposts' => 60, 'fields' => 'ids', 'meta_query' => array( array( 'key' => '_st', 'value' => array( 'pending', 'working' ), 'compare' => 'IN' ) ) ) ) );
	if ( $open >= 40 ) { wp_send_json_error( array( 'msg' => 'We are very busy right now. Please try again in a few minutes.' ) ); }
	set_transient( $key, $c + 1, HOUR_IN_SECONDS );
	$id = wp_insert_post( array( 'post_type' => 'imwbd_req', 'post_status' => 'publish', 'post_title' => $t ) );
	if ( ! $id || is_wp_error( $id ) ) { wp_send_json_error( array( 'msg' => 'Could not save the request.' ) ); }
	foreach ( array( '_q' => $t, '_type' => $k, '_st' => 'pending', '_next' => 0, '_tries' => 0, '_pid' => 0, '_n' => md5( imwbd_req_norm( $t ) . $k ), '_ip' => $ip ) as $mk => $mv ) { update_post_meta( $id, $mk, $mv ); }
	imwbd_req_kick_bg();
	wp_send_json_success( array( 'state' => 'pending', 'id' => $id, 't' => substr( wp_hash( 'rq' . $id ), 0, 12 ), 'msg' => 'Request received! We are adding it now - usually within 5 minutes.' ) );
}
function imwbd_req_status() {
	$id = isset( $_POST['id'] ) ? absint( $_POST['id'] ) : 0; $t = isset( $_POST['t'] ) ? sanitize_text_field( wp_unslash( $_POST['t'] ) ) : '';
	if ( ! $id || get_post_type( $id ) !== 'imwbd_req' || ! hash_equals( substr( wp_hash( 'rq' . $id ), 0, 12 ), $t ) ) { wp_send_json_error( array( 'msg' => 'Unknown request.' ) ); }
	$st = get_post_meta( $id, '_st', true ); $pid = (int) get_post_meta( $id, '_pid', true );
	if ( $st === 'done' && $pid && get_post_status( $pid ) === 'publish' ) { wp_send_json_success( array( 'state' => 'done', 'url' => get_permalink( $pid ) ) ); }
	if ( $st === 'failed' ) { wp_send_json_success( array( 'state' => 'failed', 'msg' => (string) get_post_meta( $id, '_vmsg', true ) ?: 'Sorry, we could not add this one.' ) ); }
	if ( ! get_transient( 'imwbd_req_poke' ) ) { set_transient( 'imwbd_req_poke', 1, 20 ); imwbd_req_kick_bg(); } // a waiting visitor keeps the queue moving
	wp_send_json_success( array( 'state' => 'pending', 'msg' => $st === 'waiting' ? 'Found it. Collecting download links...' : 'Working on it... this usually takes a few minutes.' ) );
}
function imwbd_req_kick() {
	if ( ! isset( $_POST['k'] ) || ! hash_equals( imwbd_req_key(), (string) $_POST['k'] ) ) { wp_die( '', '', array( 'response' => 403 ) ); }
	ignore_user_abort( true );
	imwbd_req_tick();
	wp_die();
}
function imwbd_req_kick_bg() {
	wp_remote_post( admin_url( 'admin-ajax.php' ), array( 'timeout' => 0.01, 'blocking' => false, 'sslverify' => false, 'body' => array( 'action' => 'imwbd_req_kick', 'k' => imwbd_req_key() ) ) );
	if ( ! wp_next_scheduled( 'imwbd_req_tick_once' ) ) { wp_schedule_single_event( time() + 20, 'imwbd_req_tick_once' ); }
}
add_action( 'imwbd_req_tick_once', 'imwbd_req_tick' );

/* ---------- worker ---------- */
function imwbd_req_tick() {
	if ( get_transient( 'imwbd_req_lock' ) ) { return; }
	set_transient( 'imwbd_req_lock', 1, 240 );
	if ( function_exists( 'set_time_limit' ) ) { @set_time_limit( 240 ); }
	ignore_user_abort( true );
	$t0 = microtime( true );
	$ids = get_posts( array( 'post_type' => 'imwbd_req', 'post_status' => 'publish', 'numberposts' => 6, 'fields' => 'ids', 'orderby' => 'date', 'order' => 'ASC',
		'meta_query' => array( 'relation' => 'AND', array( 'key' => '_st', 'value' => array( 'pending', 'waiting' ), 'compare' => 'IN' ), array( 'key' => '_next', 'value' => time(), 'compare' => '<=', 'type' => 'NUMERIC' ) ) ) );
	foreach ( $ids as $id ) {
		if ( microtime( true ) - $t0 > 150 ) { break; }
		imwbd_req_run( (int) $id );
	}
	delete_transient( 'imwbd_req_lock' );
	if ( count( $ids ) >= 6 ) { imwbd_req_kick_bg(); }
}
function imwbd_req_links( $pid ) { return count( array_filter( (array) get_post_meta( $pid, '_imwbd_links', true ), 'is_array' ) ); }
function imwbd_req_fail( $id, $admin, $viewer ) { update_post_meta( $id, '_st', 'failed' ); update_post_meta( $id, '_msg', $admin ); update_post_meta( $id, '_vmsg', $viewer ); }
function imwbd_req_run( $id ) {
	$q = (string) get_post_meta( $id, '_q', true ); $type = get_post_meta( $id, '_type', true ) === 'tvshows' ? 'tvshows' : 'movies';
	$pid = (int) get_post_meta( $id, '_pid', true ); $tries = (int) get_post_meta( $id, '_tries', true ) + 1;
	update_post_meta( $id, '_tries', $tries ); update_post_meta( $id, '_st', 'working' );
	if ( ! $pid ) {
		if ( ! function_exists( 'imwbd_tmdb_import' ) ) { return imwbd_req_fail( $id, 'Importer missing', 'Sorry, requests are not available right now.' ); }
		$r = imwbd_tmdb_import( $q, $type, 0, 'draft' ); // runs the normal after-import chain: link sync, episodes, categories
		if ( is_wp_error( $r ) ) {
			if ( $r->get_error_code() === 'imwbd_exists' ) { $d = $r->get_error_data(); $pid = (int) ( is_array( $d ) ? reset( $d ) : $d ); }
			if ( ! $pid ) { return imwbd_req_fail( $id, $r->get_error_message(), 'Sorry, we could not find "' . $q . '". Check the spelling or send the IMDb link.' ); }
		} else { $pid = (int) $r; }
		update_post_meta( $id, '_pid', $pid );
	} elseif ( ! imwbd_req_links( $pid ) && function_exists( 'imwbd_fj_sync' ) ) { // second try: look for links again
		$r = imwbd_fj_sync( $pid, true );
		if ( ! is_wp_error( $r ) && ! empty( $r['episodes'] ) && function_exists( 'imwbd_fj_series_step' ) ) {
			$t1 = microtime( true );
			do { $st = imwbd_fj_series_step( $pid, 2 ); } while ( empty( $st['done'] ) && ( microtime( true ) - $t1 ) < 40 );
		}
	}
	if ( get_post_status( $pid ) === 'publish' ) { update_post_meta( $id, '_st', 'done' ); return; }
	if ( imwbd_req_links( $pid ) || imwbd_opt( 'req_publish_empty', '0' ) === '1' ) {
		wp_update_post( array( 'ID' => $pid, 'post_status' => 'publish' ) );
		update_post_meta( $id, '_st', 'done' ); update_post_meta( $id, '_msg', 'Published' );
		return;
	}
	if ( $tries >= 8 ) { return imwbd_req_fail( $id, 'Imported as draft, but no download links found on the source sites after ' . $tries . ' tries (post ' . $pid . ').', 'We found it, but it is not available on our sources yet. We will keep an eye on it.' ); }
	update_post_meta( $id, '_st', 'waiting' ); update_post_meta( $id, '_next', time() + 10 * MINUTE_IN_SECONDS ); update_post_meta( $id, '_msg', 'Draft ready, waiting for links (try ' . $tries . ')' );
}

/* ---------- no results page ---------- */
add_filter( 'imwbd_req_form_html', function () { return imwbd_req_form( true ); } );

/* ---------- admin page ---------- */
add_action( 'admin_menu', function () {
	add_submenu_page( 'imwbd-options', 'Requests', 'Requests', 'manage_options', 'imwbd-requests', 'imwbd_req_admin' );
}, 25 );
function imwbd_req_admin() {
	if ( ! current_user_can( 'manage_options' ) ) { return; }
	$rows = get_posts( array( 'post_type' => 'imwbd_req', 'numberposts' => 60, 'orderby' => 'date', 'order' => 'DESC' ) );
	echo '<div class="wrap"><h1>Viewer requests</h1>';
	if ( isset( $_GET['saved'] ) ) { echo '<div class="notice notice-success"><p>Saved.</p></div>'; }
	echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '"><input type="hidden" name="action" value="imwbd_req_save">' . wp_nonce_field( 'imwbd_req_save', '_wpnonce', true, false );
	echo '<p><label><input type="checkbox" name="req_on" value="1"' . checked( imwbd_req_on(), true, false ) . '> Requests on</label> &nbsp; ';
	echo '<label><input type="checkbox" name="req_publish_empty" value="1"' . checked( imwbd_opt( 'req_publish_empty', '0' ), '1', false ) . '> Publish even when no download links were found</label> &nbsp; ';
	echo '<label>Max requests per visitor per hour <input type="number" min="1" max="50" name="req_limit" value="' . esc_attr( imwbd_opt( 'req_limit', '5' ) ) . '" style="width:60px"></label> ';
	echo '<button class="button button-primary">Save</button></p></form>';
	echo '<p class="description">Request page: <a href="' . esc_url( imwbd_req_url() ) . '" target="_blank">' . esc_html( imwbd_req_url() ) . '</a>. If WP-Cron is switched off on your host, add a server cron that opens wp-cron.php every minute.</p>';
	echo '<table class="widefat striped"><thead><tr><th>Request</th><th>Type</th><th>Status</th><th>Note</th><th>Post</th><th>When</th><th></th></tr></thead><tbody>';
	foreach ( $rows as $r ) {
		$pid = (int) get_post_meta( $r->ID, '_pid', true );
		$retry = wp_nonce_url( admin_url( 'admin-post.php?action=imwbd_req_retry&id=' . $r->ID ), 'imwbd_req_retry' );
		$del = wp_nonce_url( admin_url( 'admin-post.php?action=imwbd_req_del&id=' . $r->ID ), 'imwbd_req_retry' );
		echo '<tr><td>' . esc_html( $r->post_title ) . '</td><td>' . esc_html( get_post_meta( $r->ID, '_type', true ) ) . '</td><td><b>' . esc_html( get_post_meta( $r->ID, '_st', true ) ) . '</b></td><td>' . esc_html( get_post_meta( $r->ID, '_msg', true ) ) . '</td><td>' . ( $pid ? '<a href="' . esc_url( get_edit_post_link( $pid ) ) . '">edit #' . $pid . '</a>' : '-' ) . '</td><td>' . esc_html( human_time_diff( strtotime( $r->post_date_gmt . ' UTC' ) ) ) . ' ago</td><td><a href="' . esc_url( $retry ) . '">Retry now</a> | <a href="' . esc_url( $del ) . '">Delete</a></td></tr>';
	}
	if ( ! $rows ) { echo '<tr><td colspan="7">No requests yet.</td></tr>'; }
	echo '</tbody></table></div>';
}
add_action( 'admin_post_imwbd_req_save', function () {
	if ( ! current_user_can( 'manage_options' ) ) { wp_die( 'Not allowed' ); }
	check_admin_referer( 'imwbd_req_save' );
	$o = get_option( 'imwbd_options', array() ); if ( ! is_array( $o ) ) { $o = array(); }
	$o['req_on'] = ! empty( $_POST['req_on'] ) ? '1' : '0';
	$o['req_publish_empty'] = ! empty( $_POST['req_publish_empty'] ) ? '1' : '0';
	$o['req_limit'] = (string) max( 1, min( 50, (int) ( isset( $_POST['req_limit'] ) ? $_POST['req_limit'] : 5 ) ) );
	update_option( 'imwbd_options', $o );
	wp_safe_redirect( admin_url( 'admin.php?page=imwbd-requests&saved=1' ) ); exit;
} );
add_action( 'admin_post_imwbd_req_retry', function () {
	if ( ! current_user_can( 'manage_options' ) ) { wp_die( 'Not allowed' ); }
	check_admin_referer( 'imwbd_req_retry' );
	$id = absint( $_GET['id'] ?? 0 );
	if ( $id && get_post_type( $id ) === 'imwbd_req' ) { update_post_meta( $id, '_st', 'pending' ); update_post_meta( $id, '_next', 0 ); update_post_meta( $id, '_tries', 0 ); imwbd_req_kick_bg(); }
	wp_safe_redirect( admin_url( 'admin.php?page=imwbd-requests' ) ); exit;
} );
add_action( 'admin_post_imwbd_req_del', function () {
	if ( ! current_user_can( 'manage_options' ) ) { wp_die( 'Not allowed' ); }
	check_admin_referer( 'imwbd_req_retry' );
	$id = absint( $_GET['id'] ?? 0 );
	if ( $id && get_post_type( $id ) === 'imwbd_req' ) { wp_delete_post( $id, true ); }
	wp_safe_redirect( admin_url( 'admin.php?page=imwbd-requests' ) ); exit;
} );
